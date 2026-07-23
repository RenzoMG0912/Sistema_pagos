const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const db = require('../config/db');
const ClientModel = require('../models/client.model');
const MessageTemplateModel = require('../models/message-template.model');
const { LIMA_OFFSET, parseYmd } = require('../utils/date.util');
const fs = require('fs');
const path = require('path');

function applyTemplate(template, values = {}) {
    const raw = String(template || '');
    return raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => String(values[key] ?? ''));
}

const MONTHS_ES_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function ymdToDate(ymd) {
    const parsed = parseYmd(ymd);
    if (!parsed) return null;
    return new Date(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0, 0);
}

function toYmd(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function addDaysYmd(ymd, daysToAdd) {
    const date = ymdToDate(ymd);
    if (!date) return ymd || '';
    date.setDate(date.getDate() + Number(daysToAdd || 0));
    return toYmd(date) || ymd || '';
}

function addMonthsYmd(ymd, monthsToAdd) {
    const date = ymdToDate(ymd);
    if (!date) return ymd || '';
    const baseDay = date.getDate();
    const shifted = new Date(date.getFullYear(), date.getMonth() + Number(monthsToAdd || 0), 1, 12, 0, 0, 0);
    const maxDay = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate();
    shifted.setDate(Math.min(baseDay, maxDay));
    return toYmd(shifted) || ymd || '';
}

function formatYmdLongEs(ymd) {
    const date = ymdToDate(ymd);
    if (!date) return '—';
    const day = String(date.getDate()).padStart(2, '0');
    const monthName = MONTHS_ES_FULL[date.getMonth()] || '';
    const year = date.getFullYear();
    return `${day}-${monthName}-${year}`;
}

function detectBrowserExecutable() {
    const candidates = [
        process.env.CHROME_PATH,
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome',
        '/snap/bin/chromium'
    ].filter(Boolean);

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }

    return null;
}

function getBrowserExecutablePath() {
    return detectBrowserExecutable();
}

function resolveAuthDataPath() {
    const envPath = process.env.WHATSAPP_AUTH_PATH;
    const httpdocsPath = path.resolve(__dirname, '../../../httpdocs/.wwebjs_auth');
    const backendPath = path.resolve(__dirname, '../../.wwebjs_auth');

    if (envPath) {
        return path.resolve(envPath);
    }

    if (fs.existsSync(httpdocsPath)) {
        return httpdocsPath;
    }

    return backendPath;
}

function getSessionId() {
    return process.env.WHATSAPP_SESSION_ID || 'netadmin-session';
}

class WhatsAppService {
    constructor() {
        this.state = 'idle';
        this.lastQr = null;
        this.lastError = null;
        this.initialized = false;
        this.initializingPromise = null;

        const browserPath = getBrowserExecutablePath();
        const authDataPath = resolveAuthDataPath();
        this.browserPath = browserPath;
        this.authDataPath = authDataPath;
        this.sessionId = getSessionId();

        try {
            fs.mkdirSync(authDataPath, { recursive: true });
        } catch (error) {
            this.state = 'error';
            this.lastError = `No se pudo preparar WHATSAPP_AUTH_PATH: ${error.message}`;
            console.error(this.lastError);
        }

        if (!browserPath) {
            this.state = 'error';
            this.lastError = 'No se encontro Chromium/Chrome en el servidor. Instala chromium-browser o define CHROME_PATH.';
            console.error(this.lastError);
        }

        this.client = new Client({
            authStrategy: new LocalAuth({
                clientId: this.sessionId,
                dataPath: authDataPath
            }),
            puppeteer: {
                ...(browserPath ? { executablePath: browserPath } : {}),
                args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
            }
        });

        console.log('WhatsApp browser path:', browserPath || 'no detectado');
        console.log('WhatsApp auth data path:', authDataPath);

        this.client.on('qr', (qr) => {
            this.state = 'qr';
            this.lastQr = qr;
            this.lastError = null;
            console.log('--- NUEVO CÓDIGO QR ---');
            qrcode.generate(qr, { small: true });
            console.log('Escanea el código QR arriba para iniciar sesión en WhatsApp.');
        });

        this.client.on('ready', () => {
            this.state = 'ready';
            this.lastError = null;
            this.initialized = true;
            console.log('WhatsApp Service is ready!');
        });

        this.client.on('authenticated', () => {
            this.state = 'authenticated';
            this.lastError = null;
            console.log('WhatsApp Authenticated');
        });

        this.client.on('auth_failure', (msg) => {
            this.state = 'auth_failure';
            this.lastError = String(msg || 'Unknown auth failure');
            console.error('WhatsApp Auth Failure:', msg);
        });

        this.client.on('disconnected', (reason) => {
            this.state = 'disconnected';
            this.lastError = String(reason || 'Disconnected');
            this.initialized = false;
            console.warn('WhatsApp disconnected:', reason);
        });
    }

    async initialize() {
        const browserPath = getBrowserExecutablePath();
        if (!browserPath) {
            this.state = 'error';
            this.lastError = 'No se encontro Chromium/Chrome en el servidor. Instala chromium-browser o configura CHROME_PATH en .env.';
            throw new Error(this.lastError);
        }

        if (this.initialized) return;
        if (this.initializingPromise) {
            await this.initializingPromise;
            return;
        }

        this.state = 'initializing';
        try {
            this.initializingPromise = this.client.initialize();
            await this.initializingPromise;
        } catch (error) {
            this.state = 'error';
            this.lastError = error.message;
            console.error('Error initializing WhatsApp client:', error);
            throw error;
        } finally {
            this.initializingPromise = null;
        }
    }

    isRecoverableSendError(error) {
        const message = String(error?.message || error || '').toLowerCase();
        return (
            message.includes('detached frame') ||
            message.includes('execution context was destroyed') ||
            message.includes('target closed') ||
            message.includes('session closed') ||
            message.includes('protocol error')
        );
    }

    async waitUntilReady(timeoutMs = 25000) {
        const startedAt = Date.now();
        while (Date.now() - startedAt < timeoutMs) {
            if (['ready', 'authenticated'].includes(this.state)) return true;
            await new Promise((resolve) => setTimeout(resolve, 750));
        }
        return ['ready', 'authenticated'].includes(this.state);
    }

    async recoverSession() {
        try {
            await this.client.destroy();
        } catch (error) {
            console.warn('No se pudo destruir cliente WhatsApp previo:', error?.message || error);
        }

        this.initialized = false;
        this.initializingPromise = null;
        this.state = 'initializing';
        await this.initialize();
        await this.waitUntilReady();
    }

    async sendWithRecovery(sendFn) {
        try {
            return await sendFn();
        } catch (error) {
            if (!this.isRecoverableSendError(error)) {
                throw error;
            }

            console.warn('Error recuperable de WhatsApp detectado. Reintentando tras reconexion:', error?.message || error);
            await this.recoverSession();
            return await sendFn();
        }
    }

    getStatus() {
        const authDataPath = this.authDataPath || resolveAuthDataPath();
        const sessionId = this.sessionId || getSessionId();
        const sessionPath = path.join(authDataPath, `session-${sessionId}`);

        return {
            status: this.state,
            hasQr: Boolean(this.lastQr),
            lastError: this.lastError,
            diagnostics: {
                browserPath: this.browserPath || null,
                authDataPath,
                authDataPathExists: fs.existsSync(authDataPath),
                sessionId,
                sessionPath,
                sessionPathExists: fs.existsSync(sessionPath)
            }
        };
    }

    getLastQr() {
        return this.lastQr;
    }

    formatPhoneToChatId(phone) {
        const digits = String(phone || '').replace(/\D/g, '');
        if (!digits) {
            throw new Error('Numero de telefono invalido');
        }

        const normalized = digits.startsWith('51') ? digits : `51${digits}`;
        return `${normalized}@c.us`;
    }

    async sendMessage(phone, message) {
        const chatId = this.formatPhoneToChatId(phone);

        try {
            await this.sendWithRecovery(async () => {
                if (!['ready', 'authenticated'].includes(this.state)) {
                    await this.initialize();
                    await this.waitUntilReady();
                }

                await this.client.sendMessage(chatId, message);
                return true;
            });
            return true;
        } catch (error) {
            console.error(`Error sending message to ${phone}:`, error);
            throw new Error(error?.message || 'No se pudo enviar el mensaje por WhatsApp');
        }
    }

    async sendDocument(phone, documentBase64, fileName, caption = '', mimeType = 'application/pdf') {
        const chatId = this.formatPhoneToChatId(phone);
        const cleanedBase64 = String(documentBase64 || '').replace(/^data:.*;base64,/, '');

        if (!cleanedBase64) {
            throw new Error('Documento base64 vacio');
        }

        try {
            await this.sendWithRecovery(async () => {
                if (!['ready', 'authenticated'].includes(this.state)) {
                    await this.initialize();
                    await this.waitUntilReady();
                }

                const media = new MessageMedia(mimeType, cleanedBase64, fileName || 'documento.pdf');
                await this.client.sendMessage(chatId, media, {
                    caption: caption || '',
                    sendMediaAsDocument: true
                });
                return true;
            });
            return true;
        } catch (error) {
            console.error(`Error sending document to ${phone}:`, error);
            throw new Error(error?.message || 'No se pudo enviar el documento por WhatsApp');
        }
    }

    // Tarea de automatización para recordatorios
    async runDailyReminders() {
        console.log('Iniciando tarea diaria de recordatorios...');
        
        try {
            await ClientModel.syncClientStates().catch((error) => {
                console.error('Error sincronizando estados de clientes antes de recordatorios:', error);
            });

            // 1. Obtener clientes con deudas (vencen hoy o en 4 días)
            const [clients] = await db.query(`
                SELECT c.*, p.name as plan_name 
                FROM clients c 
                JOIN plans p ON c.plan_id = p.id
                WHERE (
                    DATEDIFF(c.due_date, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', ?))) = 4
                    OR DATEDIFF(c.due_date, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', ?))) = 0
                    OR DATEDIFF(c.due_date, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', ?))) < 0
                )
                AND c.status NOT IN ('pagado', 'suspendido')
            `, [LIMA_OFFSET, LIMA_OFFSET, LIMA_OFFSET]);

            if (clients.length === 0) {
                console.log('No hay recordatorios para enviar hoy.');
                return;
            }

            const templates = await MessageTemplateModel.getTemplates().catch(() => MessageTemplateModel.getDefaults());
            const reminderTemplate = templates?.reminder_message || MessageTemplateModel.getDefaults().reminder_message;

            console.log(`Enviando ${clients.length} recordatorios...`);

            for (const client of clients) {
                const [diffRows] = await db.query(
                    'SELECT DATEDIFF(?, DATE(CONVERT_TZ(UTC_TIMESTAMP(), "+00:00", ?))) AS days_left',
                    [client.due_date, LIMA_OFFSET]
                );
                const daysLeft = Number(diffRows[0]?.days_left ?? -1);
                let type = '';

                if (daysLeft === 4) {
                    type = 'pre';
                } else if (daysLeft === 0) {
                    type = 'dia';
                } else {
                    type = 'venc';
                }

                const dueYmd = String(client.due_date || '').slice(0, 10);
                const cycleStartYmd = addMonthsYmd(dueYmd, -1);
                const cutoffYmd = addDaysYmd(dueYmd, 4);

                const reminderMessage = applyTemplate(reminderTemplate, {
                    client_name: client.name,
                    plan_name: client.plan_name,
                    address: client.address || 'direccion no registrada',
                    monthly_amount: Number(client.monthly_amount || 0).toFixed(2),
                    cycle_start: formatYmdLongEs(cycleStartYmd),
                    cycle_end: formatYmdLongEs(dueYmd),
                    due_date: formatYmdLongEs(dueYmd),
                    cutoff_date: formatYmdLongEs(cutoffYmd),
                    days_left: daysLeft
                });

                // Envío con retardo de 20 segundos para simular humano
                try {
                    await this.sendMessage(client.phone, reminderMessage);
                    await db.query('INSERT INTO wa_logs (client_id, type) VALUES (?, ?)', [client.id, type]);
                    console.log(`Mensaje ${type} enviado a ${client.name}`);
                } catch (sendError) {
                    console.error(`Fallo envio ${type} a ${client.name}:`, sendError?.message || sendError);
                }

                await new Promise(resolve => setTimeout(resolve, 20000));
            }

            console.log('Tarea diaria completada.');
        } catch (error) {
            console.error('Error en la tarea diaria:', error);
        }
    }
}

module.exports = new WhatsAppService();
