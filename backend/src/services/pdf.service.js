const fs = require('fs');
const path = require('path');

let browserInstance = null;
let lastUsedAt = null;
const IDLE_TIMEOUT_MS = 4 * 60 * 1000;

const MONTHS_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function detectChromePath() {
    const candidates = [
        process.env.CHROME_PATH,
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome',
        '/snap/bin/chromium'
    ].filter(Boolean);

    for (const c of candidates) {
        if (fs.existsSync(c)) return c;
    }
    return null;
}

async function getBrowser() {
    if (browserInstance && browserInstance.connected) {
        lastUsedAt = Date.now();
        return browserInstance;
    }

    const puppeteer = require('puppeteer-core');
    const executablePath = detectChromePath();
    if (!executablePath) throw new Error('No se encontro Chrome/Chromium en el servidor.');

    browserInstance = await puppeteer.launch({
        executablePath,
        headless: 'new',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });
    lastUsedAt = Date.now();
    return browserInstance;
}

setInterval(() => {
    if (browserInstance && lastUsedAt && Date.now() - lastUsedAt > IDLE_TIMEOUT_MS) {
        browserInstance.close().catch(() => {});
        browserInstance = null;
        lastUsedAt = null;
    }
}, 60000);

function pad(v) { return String(v).padStart(2, '0'); }

function parseYmd(ymd) {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return { year: +m[1], month: +m[2], day: +m[3] };
}

function toYmd(value) {
    if (!value) return null;
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return null;
        return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function lastDayOfMonth(y, mo) { return new Date(y, mo, 0).getDate(); }

function calculateBillingCycle(paymentYmd, installYmd) {
    const p = parseYmd(paymentYmd);
    const i = parseYmd(installYmd);
    if (!p || !i) return null;

    const installDay = i.day;
    const startMo = p.month;
    const startYr = p.year;
    const maxStart = lastDayOfMonth(startYr, startMo);
    const startDate = `${startYr}-${pad(startMo)}-${pad(Math.min(installDay, maxStart))}`;

    let endMo = startMo + 1, endYr = startYr;
    if (endMo > 12) { endMo = 1; endYr += 1; }
    const maxEnd = lastDayOfMonth(endYr, endMo);
    const endDate = `${endYr}-${pad(endMo)}-${pad(Math.min(installDay, maxEnd))}`;

    return { startDate, endDate, cycleKey: `${startYr}-${pad(startMo)}` };
}

function formatDateDDMMYYYY(ymd) {
    const p = parseYmd(ymd);
    if (!p) return '—';
    return `${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

function ymdToDateObj(ymd) {
    const p = parseYmd(ymd);
    if (!p) return null;
    return new Date(p.year, p.month - 1, p.day, 12, 0, 0, 0);
}

function formatDueDate(dueDate) {
    const ymd = toYmd(dueDate);
    if (!ymd) return '-';
    return formatDateDDMMYYYY(ymd);
}

function getLogoBase64() {
    if (process.env.LOGO_PATH && fs.existsSync(process.env.LOGO_PATH)) {
        const buf = fs.readFileSync(process.env.LOGO_PATH);
        return `data:image/png;base64,${buf.toString('base64')}`;
    }

    let dir = __dirname;
    for (let i = 0; i < 6; i++) {
        const candidates = [
            path.join(dir, 'assets', 'ultranet-logo.png'),
            path.join(dir, 'httpdocs', 'assets', 'ultranet-logo.png'),
            path.join(dir, 'frontend', 'assets', 'ultranet-logo.png')
        ];
        for (const logoPath of candidates) {
            if (fs.existsSync(logoPath)) {
                const buf = fs.readFileSync(logoPath);
                return `data:image/png;base64,${buf.toString('base64')}`;
            }
        }
        dir = path.dirname(dir);
    }
    return '';
}

function buildReceiptHtml(payment, client, plan) {
    const logoUri = getLogoBase64();
    const receiptNumber = payment.receipt_number || `B-${String(payment.id).padStart(4, '0')}`;
    const total = Number(payment.amount || 0).toFixed(2);
    const clientName = client?.name || 'Cliente';
    const clientDni = client?.dni || '-';
    const clientPhone = client?.phone || '-';
    const clientAddress = client?.address || '-';
    const planName = plan?.name || 'N/A';
    const monthlyAmount = parseFloat(client?.monthly_amount || 0).toFixed(2);
    const method = payment.method || '-';
    const observations = payment.observations || '';

    const paymentDateStr = toYmd(payment.payment_date) || '';
    const paymentDateObj = ymdToDateObj(paymentDateStr) || new Date();
    const fechaFormato = `${pad(paymentDateObj.getDate())}/${pad(paymentDateObj.getMonth() + 1)}/${paymentDateObj.getFullYear()}`;

    let cicloMonthLabel = '';
    let fechaInicioCiclo = '—';
    let fechaFinCiclo = '—';
    let proximoVencimiento = formatDueDate(client?.due_date);

    const installDate = toYmd(client?.installation_date);

    if (installDate) {
        const cycle = calculateBillingCycle(paymentDateStr, installDate);
        if (cycle) {
            const startObj = ymdToDateObj(cycle.startDate);
            const endObj = ymdToDateObj(cycle.endDate);
            if (startObj) {
                cicloMonthLabel = `${MONTHS_ES[startObj.getMonth()]} ${startObj.getFullYear()}`;
                fechaInicioCiclo = formatDateDDMMYYYY(cycle.startDate);
            }
            if (endObj) {
                fechaFinCiclo = formatDateDDMMYYYY(cycle.endDate);
            }
        }
    } else {
        const yr = paymentDateObj.getFullYear();
        const mo = paymentDateObj.getMonth();
        cicloMonthLabel = `${MONTHS_ES[mo]} ${yr}`;
        const daysInMonth = new Date(yr, mo + 1, 0).getDate();
        const dueObj = ymdToDateObj(toYmd(client?.due_date));
        const paymentDay = Number(client?.payment_day || dueObj?.getDate() || paymentDateObj.getDate());
        const cycleEndDay = Math.min(Math.max(paymentDay, 1), daysInMonth);
        const moText = pad(mo + 1);
        fechaInicioCiclo = `01/${moText}/${yr}`;
        fechaFinCiclo = `${pad(cycleEndDay)}/${moText}/${yr}`;
    }

    if (fechaFinCiclo !== '—') {
        proximoVencimiento = fechaFinCiclo;
    }

    const logoImg = logoUri ? `<img src="${logoUri}" alt="UltraNet Logo" style="width: 60px; height: 60px; object-fit: contain;">` : '';

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Source+Sans+Pro:wght@400;600;700;900&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 10mm; }
body { margin: 0; padding: 0; }
</style>
</head>
<body>
<div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; background: #ffffff; padding: 30px; color: #333; border-radius: 18px; border: 1px solid #e8ecf3; overflow: hidden;">
    <div style="text-align: center; margin-bottom: 25px; display: flex; align-items: center; justify-content: center; gap: 15px;">
        ${logoImg}
        <div>
            <div style="font-size: 32px; font-weight: bold; color: #00d68f;">UltraNet</div>
            <div style="font-size: 12px; color: #999;">Sistema de Pagos</div>
        </div>
    </div>

    <div style="height: 2px; background: #00d68f; margin: 20px 0;"></div>

    <div style="background: #f5f5f5; padding: 15px; border-radius: 6px; margin-bottom: 20px; border-left: 4px solid #00d68f;">
        <div style="font-size: 13px; font-weight: bold; color: #00d68f; margin-bottom: 5px;">Recibo N° ${receiptNumber}</div>
        <div style="font-size: 11px; color: #666;">Fecha de emisión: ${fechaFormato}</div>
    </div>

    <div style="margin-bottom: 20px;">
        <div style="font-size: 11px; font-weight: bold; text-transform: uppercase; color: #999; margin-bottom: 8px; border-bottom: 1px solid #eee; padding-bottom: 5px;">Información del Cliente</div>
        <div style="font-size: 14px; font-weight: bold; margin-bottom: 5px; color: #333;">${clientName}</div>
        <div style="font-size: 12px; color: #666; line-height: 1.5;">
            <div><strong>DNI/RUC:</strong> ${clientDni}</div>
            <div><strong>Teléfono:</strong> ${clientPhone}</div>
            <div><strong>Dirección:</strong> ${clientAddress}</div>
        </div>
    </div>

    <div style="background: #eef6ff; border: 1px solid #d7eaff; border-radius: 10px; padding: 14px; margin-bottom: 20px;">
        <div style="font-size: 12px; font-weight: bold; color: #1e3a8a; margin-bottom: 10px;">Ciclo de facturación - ${cicloMonthLabel}</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div style="background: #ffffff; border: 1px solid #dbeafe; border-radius: 8px; padding: 10px; text-align: center;">
                <div style="font-family: 'Source Sans Pro', Arial, Helvetica, sans-serif; font-size: 14px; font-weight: 900; color: #2F63F5;">${fechaInicioCiclo}</div>
                <div style="font-family: Arial, sans-serif; font-size: 11px; font-weight: normal; color: #64748b; margin-top: 4px; text-transform: uppercase;">Inicio de ciclo</div>
            </div>
            <div style="background: #ffffff; border: 1px solid #dbeafe; border-radius: 8px; padding: 10px; text-align: center;">
                <div style="font-family: 'Source Sans Pro', Arial, Helvetica, sans-serif; font-size: 14px; font-weight: 900; color: #2F63F5;">${fechaFinCiclo}</div>
                <div style="font-family: Arial, sans-serif; font-size: 11px; font-weight: normal; color: #64748b; margin-top: 4px; text-transform: uppercase;">Último día de pago</div>
            </div>
        </div>
    </div>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 25px;">
        <div style="background: #f5f5f5; padding: 12px; border-radius: 6px;">
            <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; color: #999; margin-bottom: 5px;">Plan Contratado</div>
            <div style="font-size: 13px; font-weight: bold; color: #00d68f;">${planName}</div>
        </div>
        <div style="background: #f5f5f5; padding: 12px; border-radius: 6px;">
            <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; color: #999; margin-bottom: 5px;">Monto Mensual</div>
            <div style="font-size: 13px; font-weight: bold; color: #333;">S/ ${monthlyAmount}</div>
        </div>
    </div>

    <div style="background: linear-gradient(135deg, #00d68f 0%, #00a566 100%); color: white; padding: 30px; border-radius: 8px; text-align: center; margin: 30px 0;">
        <div style="font-size: 12px; font-weight: bold; text-transform: uppercase; opacity: 0.95;">Monto Pagado</div>
        <div style="font-size: 42px; font-weight: bold; margin-top: 10px;">S/ ${total}</div>
    </div>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px;">
        <div style="background: #f5f5f5; padding: 12px; border-radius: 6px;">
            <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; color: #999; margin-bottom: 5px;">Método de Pago</div>
            <div style="font-size: 12px; font-weight: bold; color: #333;">${method}</div>
        </div>
        <div style="background: #f5f5f5; padding: 12px; border-radius: 6px;">
            <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; color: #999; margin-bottom: 5px;">Próximo Vencimiento</div>
            <div style="font-size: 12px; font-weight: bold; color: #333;">${proximoVencimiento}</div>
        </div>
    </div>

    ${observations ? `
    <div style="background: #f5f5f5; padding: 12px; border-radius: 6px; margin-bottom: 20px;">
        <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; color: #999; margin-bottom: 5px;">Observaciones</div>
        <div style="font-size: 12px; color: #666;">${observations}</div>
    </div>` : ''}

    <div style="height: 1px; background: #eee; margin: 25px 0;"></div>

    <div style="text-align: center; color: #999; font-size: 11px;">
        <div>Gracias por su preferencia</div>
    </div>
</div>
</body>
</html>`;
}

async function generateReceiptPdf(payment, client, plan) {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
        const html = buildReceiptHtml(payment, client, plan);
        await page.setContent(html, { waitUntil: 'networkidle0' });
        await page.evaluate(() => document.fonts.ready);
        const pdfBuffer = await page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' }
        });
        return pdfBuffer;
    } finally {
        await page.close();
    }
}

module.exports = { generateReceiptPdf };
