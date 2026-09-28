// ui.js - Lógica de renderizado del sistema
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

// Hacer las funciones accesibles globalmente
window.renderStats = renderStats;
window.renderUpcomingDueDates = renderUpcomingDueDates;
window.renderPlanDistribution = renderPlanDistribution;
window.renderRecentPayments = renderRecentPayments;
window.renderCalendar = renderCalendar;
window.changeDashboardMonth = changeDashboardMonth;
window.renderReportCalendar = renderReportCalendar;
window.changeReportCalendarMonth = changeReportCalendarMonth;
window.selectReportDay = selectReportDay;
window.renderClients = renderClients;
window.renderPlans = renderPlans;
window.renderPaymentsPage = renderPaymentsPage;
window.renderWhatsAppStatus = renderWhatsAppStatus;
window.renderNotifications = renderNotifications;
window.renderMessageTemplates = renderMessageTemplates;
window.renderReports = renderReports;
window.renderProfile = renderProfile;
window.initAll = initAll;
window.initApp = initApp;
window.setClientModalTab = setClientModalTab;

let currentPlanColor = '#00d68f';
let boletasPayments = [];
let waPollingTimer = null;
let waInitAutoRequested = false;
let globalClientSearch = '';
let searchDebounceTimer = null;
let currentReportFilter = 'mensual';
let currentReportRows = [];
let reportSelectedPaymentId = null;
let currentReportRangeKey = 'this-month';
let currentReportCalendarMonth = null;
let messageTemplatesCache = null;

function normalizeSearchText(value) {
    return String(value || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

const DEFAULT_MESSAGE_TEMPLATES = {
    reminder_message: `Buen dia {client_name}

Andina le recuerda que el pago de su servicio de {plan_name} de {address} ya está próximo a vencer por el monto de S/ {monthly_amount} que corresponde a la mensualidad desde {cycle_start} hasta {cycle_end}.

📅 Fecha límite de pago: {due_date}
⛔ Fecha de corte por falta de pago: {cutoff_date}

Para evitar la SUSPENSIÓN DEL SERVICIO, realiza tu pago antes de la fecha límite.

Puedes pagar en nuestra Oficina o YAPE 914 698 495 a nombre de PeruMax SAC y enviarnos una foto del pago por este medio.

📲 Si ya realizaste el pago, por favor ignora este mensaje.

Para cualquier consulta sobre sus Pagos puede llamar o escribir al Area de Cobranzas 914 698 495.

¡Gracias por confiar en nosotros!`,
    pdf_message: 'Hola {client_name}, adjuntamos tu boleta {receipt_number}. Fecha: {payment_date}. Monto pagado: S/ {amount}. Metodo: {method}. Gracias por tu preferencia. UltraNet.'
};

const MONTHS_ES_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function toYmdString(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function normalizeToYmdFront(value) {
    if (typeof value === 'string') {
        const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
            return `${match[1]}-${match[2]}-${match[3]}`;
        }
    }
    const date = parseDateValue(value);
    if (date) return toYmdString(date);
    return null;
}

function addDaysToYmd(ymd, daysToAdd) {
    const base = parseDateValue(ymd);
    if (!base) return ymd || '';
    const shifted = new Date(base.getTime());
    shifted.setDate(shifted.getDate() + Number(daysToAdd || 0));
    return toYmdString(shifted) || ymd || '';
}

function addMonthsToYmdFront(ymd, monthsToAdd) {
    const base = parseDateValue(ymd);
    if (!base) return ymd || '';
    const originalDay = base.getDate();
    const shifted = new Date(base.getFullYear(), base.getMonth() + Number(monthsToAdd || 0), 1, 12, 0, 0, 0);
    const maxDay = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate();
    shifted.setDate(Math.min(originalDay, maxDay));
    return toYmdString(shifted) || ymd || '';
}

function formatYmdLongEs(ymd) {
    const date = parseDateValue(ymd);
    if (!date) return '—';
    const day = String(date.getDate()).padStart(2, '0');
    const monthName = MONTHS_ES_FULL[date.getMonth()] || '';
    const year = date.getFullYear();
    return `${day}-${monthName}-${year}`;
}

// Calcular ciclo de facturación basado en fecha de instalación
// Retorna { startDate: 'YYYY-MM-DD', endDate: 'YYYY-MM-DD', installationDay, cycleKey }
function calculateBillingCycleFront(paymentDateYmd, installationDateYmd) {
    if (!paymentDateYmd || !installationDateYmd) return null;

    const paymentDate = parseDateValue(paymentDateYmd);
    const installationDate = parseDateValue(installationDateYmd);
    
    if (!paymentDate || !installationDate) return null;

    const installDay = installationDate.getDate();
    const paymentYear = paymentDate.getFullYear();
    const paymentMonth = paymentDate.getMonth() + 1;
    // El ciclo siempre corresponde al mes en que se registra el pago:
    // inicio = día de instalación en ese mes, fin = mismo día en el mes siguiente.
    let cycleStartMonth = paymentMonth;
    let cycleStartYear = paymentYear;

    // Inicio: installDay del mes del ciclo
    const daysInStartMonth = new Date(cycleStartYear, cycleStartMonth, 0).getDate();
    const actualStartDay = Math.min(installDay, daysInStartMonth);
    const cycleStart = `${cycleStartYear}-${String(cycleStartMonth).padStart(2, '0')}-${String(actualStartDay).padStart(2, '0')}`;

    // Fin: día anterior al installDay del siguiente mes (o el mismo día si es el final del mes)
    let cycleEndMonth = cycleStartMonth + 1;
    let cycleEndYear = cycleStartYear;
    if (cycleEndMonth > 12) {
        cycleEndMonth = 1;
        cycleEndYear += 1;
    }

    const daysInEndMonth = new Date(cycleEndYear, cycleEndMonth, 0).getDate();
    const actualEndDay = Math.min(installDay, daysInEndMonth);
    const cycleEnd = `${cycleEndYear}-${String(cycleEndMonth).padStart(2, '0')}-${String(actualEndDay).padStart(2, '0')}`;

    // Key único para identificar el ciclo
    const cycleKey = `${cycleStartYear}-${String(cycleStartMonth).padStart(2, '0')}`;

    return {
        startDate: cycleStart,
        endDate: cycleEnd,
        installationDay: installDay,
        cycleKey: cycleKey,
        cycleMonth: cycleStartMonth,
        cycleYear: cycleStartYear
    };
}

function applyMessageTemplate(template, variables = {}) {
    return String(template || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => String(variables[key] ?? ''));
}

async function getMessageTemplates(forceRefresh = false) {
    if (!forceRefresh && messageTemplatesCache) {
        return messageTemplatesCache;
    }

    try {
        const payload = await MessageTemplateService.get();
        const templates = {
            reminder_message: String(payload?.reminder_message || DEFAULT_MESSAGE_TEMPLATES.reminder_message),
            pdf_message: String(payload?.pdf_message || DEFAULT_MESSAGE_TEMPLATES.pdf_message)
        };
        messageTemplatesCache = templates;
        return templates;
    } catch (error) {
        console.warn('No se pudieron cargar las plantillas personalizadas, se usarán las predeterminadas.', error);
        return { ...DEFAULT_MESSAGE_TEMPLATES };
    }
}

async function renderMessageTemplates() {
    const reminderInput = document.getElementById('txtReminderMessage');
    const pdfInput = document.getElementById('txtPdfMessage');
    const editButton = document.getElementById('btnEditMessages');
    const saveButton = document.getElementById('btnSaveMessages');
    if (!reminderInput || !pdfInput || !editButton || !saveButton) return;

    const templates = await getMessageTemplates();
    reminderInput.value = templates.reminder_message;
    pdfInput.value = templates.pdf_message;

    reminderInput.disabled = true;
    pdfInput.disabled = true;
    saveButton.disabled = true;

    editButton.onclick = () => {
        reminderInput.disabled = false;
        pdfInput.disabled = false;
        reminderInput.focus();
        saveButton.disabled = false;
    };

    saveButton.onclick = async () => {
        const reminder_message = String(reminderInput.value || '').trim();
        const pdf_message = String(pdfInput.value || '').trim();

        if (!reminder_message || !pdf_message) {
            notificar('Dato inválido', 'Ambos mensajes deben tener contenido.', 'error');
            return;
        }

        try {
            await MessageTemplateService.update({ reminder_message, pdf_message });
            messageTemplatesCache = { reminder_message, pdf_message };
            reminderInput.disabled = true;
            pdfInput.disabled = true;
            saveButton.disabled = true;
            notificar('Guardado', 'Las plantillas fueron actualizadas.', 'success');
        } catch (error) {
            notificar('Error', error.message || 'No se pudieron guardar las plantillas.', 'error');
        }
    };
}

function getMonthOffsetYmd(monthOffset = 0) {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() + monthOffset, now.getDate());
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getDateOffsetYmd(daysOffset = 0) {
    const now = new Date();
    const shifted = new Date(now.getFullYear(), now.getMonth(), now.getDate() + Number(daysOffset || 0));
    return toYmdString(shifted) || getTodayInLimaYmd();
}

function syncReportRangeButtons(activeKey) {
    currentReportRangeKey = activeKey || currentReportRangeKey;

    document.querySelectorAll('.report-range-btn').forEach((button) => {
        const isActive = button.dataset.reportRange === currentReportRangeKey;
        button.classList.toggle('active', isActive);
        if (isActive) {
            button.setAttribute('aria-pressed', 'true');
        } else {
            button.setAttribute('aria-pressed', 'false');
        }
    });
}

function getWhatsAppIconSvg(size = 16) {
    return `<svg class="wa-svg-icon" viewBox="0 0 448 512" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="M380.9 97.1C339-7.8 215.4-32.7 117.3 24.9C18.5 83-24.6 203.3 14.6 307.8L0 384l78.7-14.2c97.6 52 220.3 15.7 275.5-80.6c53.7-93.8 26.4-213.2-73.3-291.1zM224 345.6c-29.6 0-58.5-7.9-83.8-22.9l-6-3.6l-46.7 8.4l8.7-45.2l-3.9-6.2c-16.5-26.2-25.2-56.4-25.2-87.3c0-89.7 73-162.7 162.8-162.7c43.5 0 84.3 16.9 115.1 47.7s47.7 71.6 47.7 115.1c0 89.8-73.1 162.7-162.7 162.7zm89.4-121.9c-4.9-2.5-28.8-14.2-33.3-15.8c-4.5-1.7-7.8-2.5-11.1 2.5c-3.3 4.9-12.8 15.8-15.7 19.1c-2.9 3.3-5.8 3.7-10.7 1.2c-29.1-14.5-48.2-25.9-67.4-58.8c-5.1-8.8 5.1-8.2 14.5-27.3c1.6-3.3 .8-6.2-.4-8.7c-1.2-2.5-11.1-26.8-15.2-36.6c-4-9.7-8.1-8.4-11.1-8.6c-2.9-.1-6.2-.1-9.5-.1s-8.7 1.2-13.3 6.2s-17.4 17-17.4 41.4s17.8 48 20.3 51.3c2.5 3.3 34.9 53.3 84.6 74.7c31.4 13.6 43.7 14.8 59.4 12.4c9.6-1.4 28.8-11.8 32.8-23.2s4-21.2 2.8-23.2c-1.1-2-4.4-3.3-9.3-5.8z"/></svg>`;
}

function updateWhatsAppSidebarLight(statusRaw) {
    const light = document.getElementById('waLight');
    if (!light) return;

    const status = String(statusRaw || '').toLowerCase();
    let cls = 'wa-light-off';
    let title = 'WhatsApp desconectado';

    if (status === 'qr') {
        cls = 'wa-light-pending';
        title = 'WhatsApp pendiente QR';
    } else if (status === 'authenticated' || status === 'initializing') {
        cls = 'wa-light-auth';
        title = 'WhatsApp autenticando';
    } else if (status === 'ready') {
        cls = 'wa-light-ready';
        title = 'WhatsApp activo';
    }

    light.className = `wa-light ${cls}`;
    light.title = title;
}

function setCurrentPlanColor(colorValue) {
    const safeColor = String(colorValue || '').trim() || '#00d68f';
    currentPlanColor = safeColor;

    const planColor = document.getElementById('planColor');
    const planColorDot = document.getElementById('planColorDot');
    const planColorBar = document.getElementById('planColorBar');

    if (planColorDot) planColorDot.style.background = safeColor;
    if (planColorBar) planColorBar.style.background = safeColor;

    const isHex = /^#[0-9a-fA-F]{6}$/.test(safeColor);
    if (planColor && isHex) {
        planColor.value = safeColor;
    }
}

function hasActiveSession() {
    return sessionStorage.getItem('isAuth') === 'true' && !!sessionStorage.getItem('token');
}

function setClientModalTab(tabName) {
    const buttons = document.querySelectorAll('.client-tab-btn');
    const panels = document.querySelectorAll('.client-form-panel');

    buttons.forEach(button => {
        button.classList.toggle('active', button.dataset.clientTab === tabName);
    });

    panels.forEach(panel => {
        panel.classList.toggle('active', panel.dataset.clientPanel === tabName);
    });
}

function syncClientPlanPrice() {
    const fCl = document.getElementById('fCl');
    if (!fCl || !fCl.plan_id || !fCl.monthly_amount) return;

    const selectedOption = fCl.plan_id.options[fCl.plan_id.selectedIndex];
    const planPrice = selectedOption ? selectedOption.dataset.price : '';

    if (planPrice) {
        fCl.monthly_amount.value = planPrice;
    } else {
        fCl.monthly_amount.value = '';
    }
}

async function initAll() {
    try {
        // Inicia WhatsApp en segundo plano apenas entra al sistema.
        await ensureWhatsAppInit();

        await renderStats();
        await renderUpcomingDueDates();
        await renderPlanDistribution();
        await renderRecentPayments();
        await renderCalendar();
        
        // Cargar clientes en la tabla de la página de clientes si está activa
        const clientsPage = document.getElementById('page-clientes');
        if (clientsPage && clientsPage.classList.contains('active')) {
            await renderClients('tbClFull');
        }

        // Cargar planes si la página de planes está activa
        const plansPage = document.getElementById('page-planes');
        if (plansPage && plansPage.classList.contains('active')) {
            await renderPlans();
        }

        // Cargar pagos si la página de pagos está activa
        const paymentsPage = document.getElementById('page-pagos');
        if (paymentsPage && paymentsPage.classList.contains('active')) {
            await renderPaymentsPage();
        }

        // Cargar whatsapp si la página de whatsapp está activa
        const waPage = document.getElementById('page-whatsapp');
        if (waPage && waPage.classList.contains('active')) {
            await renderWhatsAppStatus();
        }

        const reportsPage = document.getElementById('page-reportes');
        if (reportsPage && reportsPage.classList.contains('active')) {
            await renderReports();
            await renderReportCalendar();
        }

        const messagesPage = document.getElementById('page-mensajes');
        if (messagesPage && messagesPage.classList.contains('active')) {
            await renderMessageTemplates();
        }

        // Precargar contador de notificaciones para la campana
        await renderNotifications();
    } catch (error) {
        console.error('Error inicializando datos:', error);
    }
}

async function renderBoletas() {
    const sel = document.getElementById('selBolPayment');
    const preview = document.getElementById('boletaPreview');
    const btnPrint = document.getElementById('btnBolPrint');
    const btnSendWa = document.getElementById('btnBolSendWa');

    if (!sel || !preview || !btnPrint || !btnSendWa) return;

    try {
        boletasPayments = await PaymentService.getAllForStats();

        const searchTerm = normalizeSearchText(globalClientSearch);
        if (searchTerm) {
            boletasPayments = boletasPayments.filter((p) => {
                const receiptNumber = p.receipt_number || `B-${String(p.id).padStart(4, '0')}`;
                const searchable = [receiptNumber, p.client_name, p.method, p.amount, p.payment_date]
                    .map((item) => normalizeSearchText(item))
                    .join(' ');
                return searchable.includes(searchTerm);
            });
        }

        if (!boletasPayments.length) {
            sel.innerHTML = '<option value="">No hay boletas para el filtro actual</option>';
            preview.innerHTML = '<div class="empty">No se encontraron boletas con ese filtro</div>';
            btnPrint.disabled = true;
            btnSendWa.disabled = true;
            return;
        }

        const sortedPayments = [...boletasPayments].sort((a, b) => b.id - a.id);
        boletasPayments = sortedPayments;

        sel.innerHTML = sortedPayments.map((p) => {
            const receiptNumber = p.receipt_number || `B-${String(p.id).padStart(4, '0')}`;
            const clientName = p.client_name || 'Cliente';
            return `<option value="${p.id}">${receiptNumber} - ${clientName} - S/${Number(p.amount).toFixed(2)}</option>`;
        }).join('');

        sel.onchange = async () => {
            await renderSelectedBoletaPreview(sel.value);
        };

        btnPrint.onclick = async () => {
            await printSelectedBoleta(sel.value);
        };

        btnSendWa.onclick = async () => {
                await sendSelectedBoletaWa(sel.value);
        };

        await renderSelectedBoletaPreview(sel.value);
        lucide.createIcons();
    } catch (e) { console.error(e); }
}

async function renderSelectedBoletaPreview(paymentId) {
    const preview = document.getElementById('boletaPreview');
    if (!preview) return;

    const payment = boletasPayments.find((p) => String(p.id) === String(paymentId));
    if (!payment) {
        preview.innerHTML = '<div class="empty">Seleccione un pago para ver la boleta</div>';
        return;
    }

    try {
        const [client, plans] = await Promise.all([
            ClientService.getById(payment.client_id),
            PlanService.getAll()
        ]);

        const plan = plans.find((p) => p.id == client.plan_id);
        preview.innerHTML = buildBoletaHtml(payment, client, plan);
    } catch (e) {
        console.error(e);
        preview.innerHTML = '<div class="empty">No se pudo cargar la vista previa</div>';
    }
}

function buildBoletaHtml(payment, client, plan) {
    const receiptNumber = payment.receipt_number || `B-${String(payment.id).padStart(4, '0')}`;
    const fechaPago = parseDateValue(payment.payment_date) || new Date();
    const fechaFormato = `${fechaPago.getDate().toString().padStart(2, '0')}/${(fechaPago.getMonth() + 1).toString().padStart(2, '0')}/${fechaPago.getFullYear()}`;
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const total = Number(payment.amount || 0).toFixed(2);
    const clientName = client?.name || payment.client_name || 'Cliente';
    const clientDni = client?.dni || '-';
    const clientPhone = client?.phone || '-';
    const clientAddress = client?.address || '-';
    const planName = plan?.name || 'N/A';
    const monthlyAmount = client ? parseFloat(client.monthly_amount || 0).toFixed(2) : '0.00';
    const method = payment.method || '-';
    const observations = payment.observations || '';

    // Calcular ciclo de facturación basado en installation_date
    let cicloMonthLabel = '';
    let fechaInicioCiclo = '—';
    let fechaFinCiclo = '—';
    let proximoVencimiento = client ? formatearFechaCorta(client.due_date) : '-';

    if (client?.installation_date) {
        const paymentDateYmd = toYmdString(fechaPago);
        const cycle = calculateBillingCycleFront(paymentDateYmd, client.installation_date);
        
        if (cycle) {
            const cycleStartDate = parseDateValue(cycle.startDate);
            const cycleEndDate = parseDateValue(cycle.endDate);
            
            if (cycleStartDate) {
                cicloMonthLabel = `${monthNames[cycleStartDate.getMonth()]} ${cycleStartDate.getFullYear()}`;
                fechaInicioCiclo = `${String(cycleStartDate.getDate()).padStart(2, '0')}/${String(cycleStartDate.getMonth() + 1).padStart(2, '0')}/${cycleStartDate.getFullYear()}`;
            }
            
            if (cycleEndDate) {
                fechaFinCiclo = `${String(cycleEndDate.getDate()).padStart(2, '0')}/${String(cycleEndDate.getMonth() + 1).padStart(2, '0')}/${cycleEndDate.getFullYear()}`;
            }
        }
    } else {
        // Fallback al cálculo anterior si no hay installation_date
        const cicloYear = fechaPago.getFullYear();
        const cicloMonth = fechaPago.getMonth();
        cicloMonthLabel = `${monthNames[cicloMonth]} ${cicloYear}`;
        const daysInCycleMonth = new Date(cicloYear, cicloMonth + 1, 0).getDate();
        const dueDateObj = parseDateValue(client?.due_date);
        const configuredPaymentDay = Number(client?.payment_day || dueDateObj?.getDate() || fechaPago.getDate());
        const cycleEndDay = Math.min(Math.max(configuredPaymentDay, 1), daysInCycleMonth);
        const cicloMonthText = String(cicloMonth + 1).padStart(2, '0');
        fechaInicioCiclo = `01/${cicloMonthText}/${cicloYear}`;
        fechaFinCiclo = `${String(cycleEndDay).padStart(2, '0')}/${cicloMonthText}/${cicloYear}`;
    }

    if (fechaFinCiclo && fechaFinCiclo !== '—') {
        proximoVencimiento = fechaFinCiclo;
    }

    return `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; padding: 30px; color: #333; border-radius: 16px; border: 1px solid #e8ecf3; box-shadow: 0 20px 48px rgba(8, 12, 32, 0.24); overflow: hidden;">
            
            <div style="text-align: center; margin-bottom: 25px; display: flex; align-items: center; justify-content: center; gap: 15px;">
                <img src="assets/ultranet-logo.png" alt="UltraNet Logo" style="width: 60px; height: 60px; object-fit: contain;">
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
                        <div style="font-size: 14px; font-weight: 800; color: #2563eb;">${fechaInicioCiclo}</div>
                        <div style="font-size: 10px; color: #64748b; margin-top: 4px; text-transform: uppercase;">Inicio de ciclo</div>
                    </div>
                    <div style="background: #ffffff; border: 1px solid #dbeafe; border-radius: 8px; padding: 10px; text-align: center;">
                        <div style="font-size: 14px; font-weight: 800; color: #2563eb;">${fechaFinCiclo}</div>
                        <div style="font-size: 10px; color: #64748b; margin-top: 4px; text-transform: uppercase;">Último día de pago</div>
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
            </div>
            ` : ''}
            
            <div style="height: 1px; background: #eee; margin: 25px 0;"></div>
            
            <div style="text-align: center; color: #999; font-size: 11px;">
                <div>Gracias por su preferencia</div>
            </div>
        </div>
    `;
}

function formatearFechaSimple(isoStr) {
    const date = parseDateValue(isoStr);
    if (!date) return '-';

    const dia = String(date.getDate()).padStart(2, '0');
    const mes = String(date.getMonth() + 1).padStart(2, '0');
    const anio = date.getFullYear();
    return `${anio}-${mes}-${dia}`;
}

async function printSelectedBoleta(paymentId) {
    const payment = boletasPayments.find((p) => String(p.id) === String(paymentId));
    if (!payment) {
        notificar('Error', 'Seleccione un pago para imprimir.', 'error');
        return;
    }

    try {
        const receiptNumber = payment.receipt_number || `B-${String(payment.id).padStart(4, '0')}`;
        const res = await fetch(`${API_URL}/payments/${payment.id}/receipt-pdf`, {
            headers: { Authorization: `Bearer ${sessionStorage.getItem('token')}` }
        });
        if (!res.ok) throw new Error('Error al generar PDF');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `boleta_${receiptNumber}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        notificar('PDF generado', 'La boleta se descargó correctamente.', 'success');
    } catch (error) {
        console.error(error);
        notificar('Error', 'No se pudo imprimir la boleta.', 'error');
    }
}

async function sendSelectedBoletaWa(paymentId) {
    const payment = boletasPayments.find((p) => String(p.id) === String(paymentId));
    if (!payment) {
        notificar('Error', 'Seleccione un pago para enviar.', 'error');
        return;
    }

    try {
        const [client, plans] = await Promise.all([
            ClientService.getById(payment.client_id),
            PlanService.getAll()
        ]);

        if (!client?.phone) {
            notificar('Error', 'El cliente no tiene numero de celular.', 'error');
            return;
        }

        if (String(client.status || '').toLowerCase() === 'suspendido') {
            notificar('Cliente suspendido', 'No se puede enviar la boleta por WhatsApp mientras el servicio esté suspendido.', 'info');
            return;
        }

        const plan = plans.find((p) => p.id == client.plan_id);

        const receiptNumber = payment.receipt_number || `B-${String(payment.id).padStart(4, '0')}`;
        const fecha = formatearFechaSimple(payment.payment_date);
        const total = Number(payment.amount || 0).toFixed(2);
        const fileName = `boleta_${receiptNumber}.pdf`;

        const templates = await getMessageTemplates();
        const caption = applyMessageTemplate(templates.pdf_message, {
            client_name: client.name || 'Cliente',
            receipt_number: receiptNumber,
            payment_date: fecha,
            amount: total,
            method: payment.method || 'N/A'
        });

        const pdfRes = await fetch(`${API_URL}/payments/${payment.id}/receipt-pdf`, {
            headers: { Authorization: `Bearer ${sessionStorage.getItem('token')}` }
        });
        if (!pdfRes.ok) throw new Error('Error al generar PDF');
        const pdfBlob = await pdfRes.blob();
        const documentBase64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = reject;
            reader.readAsDataURL(pdfBlob);
        });

        if (!documentBase64) {
            throw new Error('No se pudo generar el PDF de la boleta.');
        }

        await Api.post('/whatsapp/send-document', {
            phone: client.phone,
            documentBase64,
            fileName,
            caption,
            mimeType: 'application/pdf'
        });

        notificar('WhatsApp enviado', 'La boleta PDF fue enviada al cliente.', 'success');
    } catch (error) {
        console.error(error);
        notificar('Error', `No se pudo enviar la boleta PDF por WhatsApp. ${error.message || ''}`.trim(), 'error');
    }
}

window.openReportBoleta = async (paymentId) => {
    const content = document.getElementById('boletaContent');
    if (!content) return;

    let payment = boletasPayments.find((p) => String(p.id) === String(paymentId));
    if (!payment) {
        try {
            const payments = await PaymentService.getAllForStats();
            boletasPayments = Array.isArray(payments) ? [...payments] : [];
            payment = boletasPayments.find((p) => String(p.id) === String(paymentId));
        } catch (error) {
            console.error(error);
        }
    }

    if (!payment) {
        notificar('Error', 'No se encontró la boleta seleccionada.', 'error');
        return;
    }

    try {
        const [client, plans] = await Promise.all([
            ClientService.getById(payment.client_id),
            PlanService.getAll()
        ]);

        const plan = plans.find((p) => p.id == client.plan_id);
        content.innerHTML = buildBoletaHtml(payment, client, plan);
        reportSelectedPaymentId = payment.id;
        openMo('moBol');
    } catch (error) {
        console.error(error);
        notificar('Error', 'No se pudo cargar la vista previa de la boleta.', 'error');
    }
};

async function renderWhatsAppStatus() {
    const el = document.getElementById('waStatus');
    const qrBox = document.getElementById('waQrBox');
    const qrImg = document.getElementById('waQrImg');
    const qrHint = document.getElementById('waQrHint');
    const btnInit = document.getElementById('btnWaInit');
    if (!el) return;
    try {
        await ensureWhatsAppInit();

        const res = await Api.get('/whatsapp/status');
        const status = String(res.status || 'idle').toLowerCase();
        updateWhatsAppSidebarLight(status);
        const diagnostics = res.diagnostics || {};
        const labelMap = {
            ready: 'Conectado',
            authenticated: 'Autenticado',
            qr: 'Pendiente QR',
            initializing: 'Inicializando',
            auth_failure: 'Fallo de autenticacion',
            disconnected: 'Desconectado',
            error: 'Error',
            idle: 'Inactivo'
        };

        const styleMap = {
            ready: 'p-g',
            authenticated: 'p-b',
            qr: 'p-a',
            initializing: 'p-b',
            auth_failure: 'p-r',
            disconnected: 'p-r',
            error: 'p-r',
            idle: 'p-r'
        };

        el.textContent = labelMap[status] || status;
        el.className = `pill ${styleMap[status] || 'p-r'}`;

        if (res.lastError && qrHint) {
            const sessionState = diagnostics.sessionPathExists
                ? 'sesion detectada'
                : 'sesion no detectada';
            const browserState = diagnostics.browserPath
                ? `browser: ${diagnostics.browserPath}`
                : 'browser no detectado';
            qrHint.textContent = `WhatsApp no pudo iniciar: ${res.lastError} | ${sessionState} | ${browserState}`;
        }

        if (btnInit) {
            btnInit.onclick = async () => {
                btnInit.disabled = true;
                btnInit.innerHTML = '<i data-lucide="qr-code" size="16"></i> Inicializando...';
                try {
                    waInitAutoRequested = true;
                    await Api.post('/whatsapp/initialize', {});
                    await refreshWhatsAppQr();
                    await renderWhatsAppStatus();
                } catch (error) {
                    console.error(error);
                    notificar('Error', 'No se pudo iniciar WhatsApp.', 'error');
                } finally {
                    btnInit.disabled = false;
                    btnInit.innerHTML = '<i data-lucide="qr-code" size="16"></i> Reconectar / Generar QR';
                    lucide.createIcons();
                }
            };
        }

        if (qrBox && qrImg && qrHint) {
            await refreshWhatsAppQr();
        }

        if (!waPollingTimer) {
            waPollingTimer = setInterval(async () => {
                const page = document.getElementById('page-whatsapp');
                if (!page || !page.classList.contains('active')) return;
                await refreshWhatsAppQr();
                await renderWhatsAppStatusOnce();
            }, 5000);
        }
    } catch (e) {
        updateWhatsAppSidebarLight('error');
        el.textContent = 'Error de conexión';
        el.className = 'pill p-r';
    }
}

async function renderNotifications() {
    const notifList = document.getElementById('notifListPage') || document.getElementById('notifList');
    const notifCount = document.getElementById('notifCountPage') || document.getElementById('notifCount');
    if (!notifList) return;

    if (!hasActiveSession()) {
        if (notifCount) notifCount.textContent = '0 registros';
        notifList.innerHTML = '<div class="empty" style="padding:1rem;">Inicia sesión para ver notificaciones</div>';
        return;
    }

    try {
        const logs = await WhatsAppService.getLogs(150);
        if (notifCount) notifCount.textContent = `${logs?.length || 0} registros`;

        if (!logs || !logs.length) {
            notifList.innerHTML = '<div class="empty" style="padding:1rem;">No hay notificaciones registradas</div>';
            return;
        }

        const typeLabels = {
            boleta_pdf: 'Boleta PDF',
            manual: 'Manual',
            pre: 'Recordatorio 4 días',
            dia: 'Recordatorio hoy',
            venc: 'Recordatorio vencido'
        };

        notifList.innerHTML = logs.map((log) => {
            const typeLabel = typeLabels[log.type] || log.type || 'WhatsApp';
            const detail = log.type === 'boleta_pdf'
                ? 'Se envió la boleta en PDF al cliente.'
                : (log.type === 'manual'
                    ? 'Mensaje manual enviado desde la interfaz.'
                    : 'Comunicado automático enviado por WhatsApp.');

            return `
                <div class="notif-item">
                    <div class="notif-item-top">
                        <div class="notif-item-name">${log.client_name || 'Cliente'}</div>
                        <div class="notif-item-date">${formatearFecha(log.sent_at)}</div>
                    </div>
                    <div style="display:flex; gap:.45rem; align-items:center; margin:.2rem 0 .35rem;">
                        <span class="pill p-gr">${typeLabel}</span>
                        <span class="pill ${log.status === 'enviado' ? 'p-g' : 'p-r'}">${String(log.status || '').toUpperCase()}</span>
                    </div>
                    <div class="notif-item-detail">${detail}</div>
                    <div class="notif-item-detail" style="margin-top:.2rem;">${log.client_phone || ''}</div>
                </div>
            `;
        }).join('');

        lucide.createIcons();
    } catch (error) {
        console.error(error);
        notifList.innerHTML = '<div class="empty" style="padding:1rem;">No se pudo cargar el historial de notificaciones</div>';
    }
}

async function ensureWhatsAppInit() {
    if (waInitAutoRequested) return;
    waInitAutoRequested = true;
    try {
        await Api.post('/whatsapp/initialize', {});
    } catch (error) {
        console.error('No se pudo iniciar WhatsApp automáticamente:', error);
    }
}

async function renderWhatsAppStatusOnce() {
    const el = document.getElementById('waStatus');
    if (!el) return;

    try {
        const res = await Api.get('/whatsapp/status');
        const status = String(res.status || 'idle').toLowerCase();
        updateWhatsAppSidebarLight(status);
        const labelMap = {
            ready: 'Conectado',
            authenticated: 'Autenticado',
            qr: 'Pendiente QR',
            initializing: 'Inicializando',
            auth_failure: 'Fallo de autenticacion',
            disconnected: 'Desconectado',
            error: 'Error',
            idle: 'Inactivo'
        };

        const styleMap = {
            ready: 'p-g',
            authenticated: 'p-b',
            qr: 'p-a',
            initializing: 'p-b',
            auth_failure: 'p-r',
            disconnected: 'p-r',
            error: 'p-r',
            idle: 'p-r'
        };

        el.textContent = labelMap[status] || status;
        el.className = `pill ${styleMap[status] || 'p-r'}`;
    } catch (e) {
        updateWhatsAppSidebarLight('error');
        el.textContent = 'Error de conexión';
        el.className = 'pill p-r';
    }
}

async function refreshWhatsAppQr() {
    const qrBox = document.getElementById('waQrBox');
    const qrImg = document.getElementById('waQrImg');
    const qrHint = document.getElementById('waQrHint');
    if (!qrBox || !qrImg || !qrHint) return;

    try {
        const res = await Api.get('/whatsapp/qr');
        if (res.available && res.dataUrl) {
            qrImg.src = res.dataUrl;
            qrBox.style.display = 'flex';
            qrHint.textContent = 'Escanea este código desde WhatsApp > Dispositivos vinculados';
        } else {
            qrImg.removeAttribute('src');
            qrBox.style.display = 'none';
            qrHint.textContent = 'Aún no hay QR disponible. Pulsa Reconectar / Generar QR.';
        }
    } catch (error) {
        qrImg.removeAttribute('src');
        qrBox.style.display = 'none';
        qrHint.textContent = 'No se pudo consultar el QR. Pulsa Reconectar / Generar QR.';
    }
}

async function renderReports(page = 1) {
    const tb = document.getElementById('tbReport');
    const monthFromInput = document.getElementById('reportMonthFrom');
    const monthToInput = document.getElementById('reportMonthTo');
    const clientSelect = document.getElementById('reportClient');
    const reportTitle = document.getElementById('reportTitle');
    const reportSubtitle = document.getElementById('reportSubtitle');
    const reportBars = document.getElementById('reportBars');
    const reportCount = document.getElementById('reportCount');
    const reportClientCount = document.getElementById('reportClientCount');
    const reportTotal = document.getElementById('reportTotal');
    const reportPaidPeople = document.getElementById('reportPaidPeople');
    const reportClientTitle = document.getElementById('reportClientTitle');
    const reportClientInfo = document.getElementById('reportClientInfo');
    const reportClientHistory = document.getElementById('reportClientHistory');

    if (!tb || !monthFromInput || !monthToInput || !clientSelect) return;

    // Guardar estado de paginación
    const stateKey = 'reports';
    if (!currentPaginationState[stateKey]) currentPaginationState[stateKey] = { page: 1, limit: 10 };
    currentPaginationState[stateKey].page = page;

    try {
        currentReportFilter = 'mensual';

        const currentDate = getTodayInLimaYmd();
        if (!monthFromInput.value) {
            monthFromInput.value = currentDate;
        }
        if (!monthToInput.value) {
            monthToInput.value = currentDate;
        }

        syncReportRangeButtons(currentReportRangeKey);

        if (monthFromInput.value > monthToInput.value) {
            const temp = monthFromInput.value;
            monthFromInput.value = monthToInput.value;
            monthToInput.value = temp;
        }

        const [clients, paymentsResult] = await Promise.all([
            ClientService.getAllForStats(),
            PaymentService.getAll({
                page: 1,
                limit: 5000, // Get all for summary calculations
                dateFrom: monthFromInput.value,
                dateTo: monthToInput.value,
                clientId: clientSelect.value !== 'all' ? clientSelect.value : ''
            })
        ]);

        boletasPayments = Array.isArray(paymentsResult.data) ? [...paymentsResult.data] : [];

        const clientById = new Map(clients.map((c) => [String(c.id), c]));
        const selectedClientId = clientSelect.value || 'all';

        const selectedFrom = normalizeToYmdFront(monthFromInput.value) || currentDate;
        const selectedTo = normalizeToYmdFront(monthToInput.value) || selectedFrom;

        const fromLabel = formatearFechaSoloDia(selectedFrom);
        const toLabel = formatearFechaSoloDia(selectedTo);
        const rangeLabel = selectedFrom === selectedTo ? fromLabel : `${fromLabel} a ${toLabel}`;

        const searchTerm = normalizeSearchText(globalClientSearch);

        // For summary stats (totals, bars, etc), we need all payments in range
        // Use the payments we already fetched (with high limit)
        const inRange = boletasPayments;

        let filtered = inRange;
        if (selectedClientId !== 'all') {
            filtered = filtered.filter((p) => String(p.client_id) === String(selectedClientId));
        }

        if (searchTerm) {
            filtered = filtered.filter((p) => {
                const client = clientById.get(String(p.client_id)) || {};
                const receiptNumber = p.receipt_number || `B-${String(p.id).padStart(4, '0')}`;
                const searchable = [
                    receiptNumber,
                    p.client_name,
                    client.name,
                    client.dni,
                    p.method,
                    p.amount,
                    p.payment_date,
                    p.observations
                ].map((item) => normalizeSearchText(item)).join(' ');
                return searchable.includes(searchTerm);
            });
        }

        if (clientSelect.options.length <= 1 || clientSelect.dataset.loaded !== 'true') {
            clientSelect.innerHTML = '<option value="all">Todos los clientes</option>' +
                clients
                    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
                    .map((c) => `<option value="${c.id}">${c.name} (${c.dni || 'SIN DNI'})</option>`)
                    .join('');
            clientSelect.dataset.loaded = 'true';
            clientSelect.value = selectedClientId;
        }

        // Calculate summary stats from all filtered payments
        const totalsByClient = new Map();
        let totalMonth = 0;

        filtered.forEach((p) => {
            const clientName = p.client_name || clientById.get(String(p.client_id))?.name || 'Cliente';
            const amount = Number(p.amount || 0);
            totalMonth += amount;
            const prev = totalsByClient.get(clientName) || 0;
            totalsByClient.set(clientName, prev + amount);
        });

        const uniqueClientCount = new Set(filtered.map((p) => String(p.client_id))).size;

        if (reportTitle) reportTitle.textContent = `Reporte de pagos - ${rangeLabel}`;
        if (reportSubtitle) reportSubtitle.textContent = selectedClientId === 'all'
            ? 'Pagos del rango seleccionado, clientes que pagaron y boletas del periodo'
            : 'Pagos filtrados por cliente en el rango seleccionado';

        // Now fetch paginated data for the table
        const limit = currentPaginationState[stateKey].limit;
        const paginatedResult = await PaymentService.getAll({
            page,
            limit,
            search: searchTerm,
            clientId: selectedClientId !== 'all' ? selectedClientId : '',
            dateFrom: selectedFrom,
            dateTo: selectedTo
        });

        const sorted = paginatedResult.data;

        const totalItems = paginatedResult.total;
        const totalPages = paginatedResult.totalPages;

        if (!sorted.length) {
            tb.innerHTML = '<tr><td colspan="7" class="empty">No hay pagos registrados para este filtro</td></tr>';
            if (reportCount) reportCount.textContent = '0';
            if (reportClientCount) reportClientCount.textContent = '0';
            if (reportTotal) reportTotal.textContent = 'S/ 0.00';
            currentReportRows = [];
            if (reportBars) reportBars.innerHTML = '<div class="empty">Sin datos para construir barras</div>';
            if (reportPaidPeople) reportPaidPeople.innerHTML = '<div class="empty" style="padding: 1rem;">Sin pagos para este periodo</div>';
        } else {
            tb.innerHTML = sorted.map((p, i) => {
                const client = clientById.get(String(p.client_id)) || {};
                const planName = client.plan_name || 'Plan';
                const receiptNumber = p.receipt_number || `B-${String(p.id).padStart(4, '0')}`;
                // Global index considering pagination
                const globalIndex = (page - 1) * limit + i + 1;
                return `
                    <tr>
                        <td style="color: var(--text3); font-size: 0.75rem;">${globalIndex}</td>
                        <td style="white-space: nowrap;">${formatearFechaConHora(p.payment_date)}</td>
                        <td><b>${p.client_name || client.name || 'Cliente'}</b></td>
                        <td><span class="pill p-gr">${planName}</span></td>
                        <td style="font-weight: 700; color: var(--green); white-space: nowrap;">S/ ${Number(p.amount || 0).toFixed(2)}</td>
                        <td><span class="pill p-b">${p.method || 'N/A'}</span></td>
                        <td>
                            <button class="btn btn-gh" style="padding:.38rem .58rem;" onclick="openReportBoleta(${p.id})">
                                <i data-lucide="eye" size="14"></i> ${receiptNumber}
                            </button>
                        </td>
                    </tr>
                `;
            }).join('');

            if (reportCount) reportCount.textContent = String(totalItems);
            if (reportClientCount) reportClientCount.textContent = String(uniqueClientCount);
            if (reportTotal) reportTotal.textContent = `S/ ${totalMonth.toFixed(2)}`;
            currentReportRows = sorted;

            const topPeople = [...totalsByClient.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8);

            if (reportPaidPeople) {
                reportPaidPeople.innerHTML = topPeople.map(([name, amount]) => `
                    <div class="report-paid-item">
                        <span>${name}</span>
                        <strong>S/ ${Number(amount).toFixed(2)}</strong>
                    </div>
                `).join('');
            }

            if (reportBars) {
                const max = Math.max(...topPeople.map(([, amount]) => amount), 1);
                reportBars.innerHTML = topPeople.map(([name, amount]) => {
                    const pct = Math.max(8, Math.round((amount / max) * 100));
                    return `
                        <div class="report-bar-row">
                            <div class="report-bar-head">
                                <span>${name}</span>
                                <strong>S/ ${Number(amount).toFixed(2)}</strong>
                            </div>
                            <div class="report-bar-bg">
                                <div class="report-bar-fill" style="width:${pct}%;"></div>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        // Render pagination
        renderPagination('reportsPagination', {
            key: stateKey,
            currentPage: page,
            totalPages,
            totalItems: paginatedResult.total,
            limit,
            onPageChange: (p, l) => renderReports(p)
        });

        if (selectedClientId !== 'all') {
            const fromDate = parseDateValue(selectedFrom);
            const toDate = parseDateValue(selectedTo);
            const startKey = fromDate ? fromDate.getFullYear() * 100 + (fromDate.getMonth() + 1) : 0;
            const endKey = toDate ? toDate.getFullYear() * 100 + (toDate.getMonth() + 1) : 999999;

            const targetClient = clientById.get(String(selectedClientId));
            const clientPayments = boletasPayments
                .filter((p) => {
                    if (String(p.client_id) !== String(selectedClientId)) return false;
                    const pd = parseDateValue(p.payment_date);
                    if (!pd) return false;
                    const key = pd.getFullYear() * 100 + (pd.getMonth() + 1);
                    return key >= startKey && key <= endKey;
                })
                .sort((a, b) => {
                    const da = parseDateValue(a.payment_date);
                    const db = parseDateValue(b.payment_date);
                    if (!da || !db) return Number(b.id) - Number(a.id);
                    return db - da;
                });

            const monthlyMap = new Map();
            clientPayments.forEach((p) => {
                const d = parseDateValue(p.payment_date);
                if (!d) return;
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                const prev = monthlyMap.get(key) || { total: 0, count: 0 };
                prev.total += Number(p.amount || 0);
                prev.count += 1;
                monthlyMap.set(key, prev);
            });

            if (reportClientTitle) {
                reportClientTitle.textContent = `Historial de ${targetClient?.name || 'Cliente'}`;
            }
            if (reportClientInfo) {
                reportClientInfo.textContent = `${targetClient?.plan_name || 'Sin plan'} - ${targetClient?.phone || 'Sin celular'} - Estado: ${(targetClient?.status || 'activo').toUpperCase()}`;
            }
            if (reportClientHistory) {
                if (!clientPayments.length) {
                    reportClientHistory.innerHTML = '<div class="empty" style="padding: 1rem;">Este cliente no tiene pagos registrados</div>';
                } else {
                    reportClientHistory.innerHTML = [...monthlyMap.entries()]
                        .sort((a, b) => String(b[0]).localeCompare(String(a[0])))
                        .map(([monthKey, data]) => {
                            const [year, month] = monthKey.split('-');
                            const pretty = new Date(Number(year), Number(month) - 1, 1)
                                .toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
                            return `
                                <div class="report-client-month-item">
                                    <div>
                                        <div class="report-client-month">${pretty}</div>
                                        <div class="cs">${data.count} pago(s)</div>
                                    </div>
                                    <strong>S/ ${Number(data.total).toFixed(2)}</strong>
                                </div>
                            `;
                        }).join('');
                }
            }
        } else {
            if (reportClientTitle) reportClientTitle.textContent = 'Historial del cliente';
            if (reportClientInfo) reportClientInfo.textContent = 'Selecciona un cliente para ver sus pagos por meses';
            if (reportClientHistory) reportClientHistory.innerHTML = '<div class="empty" style="padding: 1rem;">Sin cliente seleccionado</div>';
        }

        await renderReportCalendar();

        lucide.createIcons();
    } catch (e) {
        console.error(e);
    }
}

function setReportRange(rangeKey) {
    const monthFromInput = document.getElementById('reportMonthFrom');
    const monthToInput = document.getElementById('reportMonthTo');
    if (!monthFromInput || !monthToInput) return;

    const today = getTodayInLimaYmd();
    const currentYear = Number(today.slice(0, 4));

    if (rangeKey === 'today') {
        monthFromInput.value = today;
        monthToInput.value = today;
    } else if (rangeKey === 'this-month') {
        monthFromInput.value = `${today.slice(0, 7)}-01`;
        monthToInput.value = today;
    } else if (rangeKey === 'last-30-days') {
        monthFromInput.value = getDateOffsetYmd(-29);
        monthToInput.value = today;
    } else if (rangeKey === 'current-year') {
        monthFromInput.value = `${currentYear}-01-01`;
        monthToInput.value = `${currentYear}-12-31`;
    }

    syncReportRangeButtons(rangeKey);

    renderReports();
}

async function renderPlans() {
    const grid = document.getElementById('planGrid');
    if (!grid) return;
    try {
        const plans = await PlanService.getAll();
        grid.innerHTML = plans.map(p => `
            <div class="pc">
                <div class="pct" style="background: ${p.color}"></div>
                <div class="pcb">
                    <div class="pc-ic"><i data-lucide="globe" size="24"></i></div>
                    <div class="pc-n">${p.name}</div>
                    <div class="pc-p"><sup>S/</sup>${p.price}<span>/mes</span></div>
                    <div class="pc-f">${p.features || 'Sin características'}</div>
                    <div style="display: flex; gap: 0.5rem; margin-top: 1rem;">
                        <button class="btn btn-gh" style="flex: 1;" onclick="editPlan(${p.id})"><i data-lucide="edit-3" size="14"></i> Editar</button>
                        <button class="btn btn-r" style="padding: 0.5rem;" onclick="deletePlan(${p.id})"><i data-lucide="trash-2" size="14"></i></button>
                    </div>
                </div>
            </div>
        `).join('');
        lucide.createIcons();
    } catch (e) { console.error(e); }
}

async function renderPaymentsPage(page = 1) {
    const tb = document.getElementById('tbPayFull');
    const sel = document.getElementById('selPayClient');
    const searchInput = document.getElementById('selPayClientSearch');
    const searchResults = document.getElementById('selPayClientResults');
    const payHistorySearch = document.getElementById('payHistorySearch');
    
    if (!tb || !sel || !searchInput || !searchResults) return;

    try {
        const [clients, plans] = await Promise.all([
            ClientService.getAllForStats(),
            PlanService.getAll()
        ]);

        const normalizeText = (value) => normalizeSearchText(value);

        const applyClientSelection = (clientId) => {
            const amountInput = document.getElementById('payAmount');
            const dateInput = document.getElementById('payDate');
            const timeInput = document.getElementById('payTime');
            const client = clients.find((c) => String(c.id) === String(clientId));

            if (!client) {
                sel.value = '';
                return;
            }

            sel.value = String(client.id);
            searchInput.value = `${client.name || 'Cliente'} (${client.dni || 'Sin DNI'})`;

            const plan = plans.find((p) => String(p.id) === String(client.plan_id));
            if (amountInput) {
                amountInput.value = plan ? parseFloat(plan.price).toFixed(2) : '';
            }
            if (dateInput && !dateInput.value) {
                dateInput.value = getTodayInDeviceYmd();
            }
            if (timeInput) {
                timeInput.value = getCurrentTimeInDeviceHm();
                }
        };

        const renderClientOptions = (queryText) => {
            const query = normalizeText(queryText);
            const filtered = clients
                .filter((c) => {
                    if (!query) return true;
                    const haystack = normalizeText(`${c.name} ${c.dni} ${c.phone}`);
                    return haystack.includes(query);
                })
                .slice(0, 30);

            if (!filtered.length) {
                searchResults.innerHTML = '<div class="pay-client-empty">Sin resultados</div>';
                searchResults.style.display = 'block';
                return;
            }

            searchResults.innerHTML = filtered.map((c) => `
                <button type="button" class="pay-client-item" data-client-id="${c.id}">
                    <strong>${c.name || 'Cliente'}</strong>
                    <span>${c.dni || 'Sin DNI'} · ${c.phone || 'Sin celular'}</span>
                </button>
            `).join('');
            searchResults.style.display = 'block';

            searchResults.querySelectorAll('.pay-client-item').forEach((itemBtn) => {
                itemBtn.onmousedown = (event) => {
                    event.preventDefault();
                    applyClientSelection(itemBtn.dataset.clientId);
                    searchResults.style.display = 'none';
                };
            });
        };

        if (!searchInput.dataset.boundClientSearch) {
            searchInput.oninput = () => {
                sel.value = '';
                renderClientOptions(searchInput.value);
            };

            searchInput.onfocus = () => {
                renderClientOptions(searchInput.value);
            };

            searchInput.onblur = () => {
                setTimeout(() => {
                    searchResults.style.display = 'none';
                }, 120);
            };

            searchInput.dataset.boundClientSearch = 'true';
        }

        searchInput.value = '';
        sel.value = '';
        searchResults.innerHTML = '';
        searchResults.style.display = 'none';

        // Si venimos del historial de un cliente, dejarlo seleccionado y listo para cobrar
        if (window.pendingPayClientId) {
            const pendingClientId = window.pendingPayClientId;
            window.pendingPayClientId = null;
            applyClientSelection(pendingClientId);
        }

        const payDateInput = document.getElementById('payDate');
        if (payDateInput && !payDateInput.value) {
            payDateInput.value = getTodayInDeviceYmd();
        }

        const payTimeInput = document.getElementById('payTime');
        if (payTimeInput) {
            payTimeInput.value = getCurrentTimeInDeviceHm();
        }

        // Load payments with pagination
        const stateKey = 'payments';
        if (!currentPaginationState[stateKey]) currentPaginationState[stateKey] = { page: 1, limit: 10 };
        currentPaginationState[stateKey].page = page;
        const limit = currentPaginationState[stateKey].limit;

        const searchTerm = normalizeText((globalClientSearch + ' ' + (payHistorySearch?.value || '')).trim());
        
        const result = await PaymentService.getAll({
            page,
            limit,
            search: searchTerm
        });

        const payments = result.data;
        const { total, totalPages } = result;

        if (!payments.length) {
            tb.innerHTML = '<tr><td colspan="6" class="empty">No hay pagos registrados</td></tr>';
            renderPagination('paymentsPagination', {
                key: stateKey,
                currentPage: page,
                totalPages: 1,
                totalItems: 0,
                limit,
                onPageChange: (p, l) => renderPaymentsPage(p)
            });
            return;
        }

        tb.innerHTML = payments.map((p, i) => {
            const receiptNumber = p.receipt_number || `B-${String(p.id).padStart(4, '0')}`;
            const globalIndex = (page - 1) * limit + i + 1;
            return `
                <tr>
                    <td style="white-space: nowrap;">${formatearFechaConHora(p.payment_date)}</td>
                    <td><b>${p.client_name || 'Cliente'}</b></td>
                    <td style="color: var(--green); font-weight: 700;">S/ ${p.amount}</td>
                    <td><span class="pill p-gr">${p.method}</span></td>
                    <td><span class="pill p-b">${receiptNumber}</span></td>
                    <td style="display: flex; gap: 0.4rem; justify-content: center;">
                        <button class="ib" title="Descargar PDF" onclick="viewReceipt(${p.id})"><i data-lucide="download" size="16"></i></button>
                        <button class="ib" title="Ver recibo" onclick="openReportBoleta(${p.id})"><i data-lucide="eye" size="16"></i></button>
                        <button class="ib" title="Eliminar pago" onclick="deletePayment(${p.id})" style="color: var(--red);"><i data-lucide="trash-2" size="16"></i></button>
                    </td>
                </tr>
            `;
        }).join('');
        lucide.createIcons();

        // Render pagination
        renderPagination('paymentsPagination', {
            key: stateKey,
            currentPage: page,
            totalPages,
            totalItems: total,
            limit,
            onPageChange: (p, l) => renderPaymentsPage(p)
        });

        // Set up search handlers (only once)
        if (payHistorySearch && !payHistorySearch.dataset.boundSearch) {
            payHistorySearch.oninput = () => {
                resetPagination('payments');
                renderPaymentsPage(1);
            };
            payHistorySearch.dataset.boundSearch = 'true';
        }

    } catch (e) { console.error(e); }
}


async function renderUpcomingDueDates() {
    const tb = document.getElementById('tbUpcoming');
    if (!tb) return;
    try {
        const clients = await ClientService.getAllForStats();
        // Se muestran los vencimientos más urgentes (primero los atrasados y luego los
        // próximos). No se excluye el estado 'pagado' porque queda fijo tras cada pago y
        // dejaba la lista vacía; solo se excluye a los clientes suspendidos.
        const upcoming = clients
            .filter(c => String(c.status || '').toLowerCase() !== 'suspendido')
            .sort((a, b) => {
                const da = normalizeToMidday(a.due_date);
                const db = normalizeToMidday(b.due_date);
                if (!da || !db) return 0;
                return da - db;
            })
            .slice(0, 5);

        if (!upcoming.length) {
            tb.innerHTML = '<tr><td colspan="4" class="empty">Todo al día</td></tr>';
            return;
        }

        tb.innerHTML = upcoming.map(c => {
            const diff = getDiffInDays(c.due_date, new Date());
            const color = diff < 0 ? 'var(--red)' : (diff <= 4 ? 'var(--amber)' : 'var(--text2)');
            const label = diff < 0 ? `Venció ${Math.abs(diff)}d` : `${diff}d`;
            
            return `
                <tr>
                    <td><b class="cl-name-link" onclick="openClientHistory(${c.id})" title="Ver historial de pagos y deuda">${c.name}</b></td>
                    <td><span class="pill p-gr">${c.plan_name || 'Básico'}</span></td>
                    <td style="color: ${color}; font-weight: 700;">${label}</td>
                    <td><button class="ib" onclick="sendWhatsApp(${c.id})"><i data-lucide="message-square" size="16"></i></button></td>
                </tr>
            `;
        }).join('');
        lucide.createIcons();
    } catch (e) { console.error(e); }
}

async function renderPlanDistribution() {
    const cont = document.getElementById('planDist');
    if (!cont) return;
    try {
        const clients = await ClientService.getAllForStats();
        const plans = await PlanService.getAllForStats();
        
        const dist = plans.map(p => {
            const count = clients.filter(c => c.plan_id === p.id).length;
            const pct = clients.length ? (count / clients.length) * 100 : 0;
            return { ...p, count, pct };
        });

        cont.innerHTML = dist.map(p => `
            <div class="pb-row">
                <div class="pb-top">
                    <span class="pb-name">${p.name}</span>
                    <span class="pb-info">${p.count} - S/ ${p.price}/mes</span>
                </div>
                <div class="pb-bg">
                    <div class="pb-fill" style="width: ${p.pct}%; background: ${p.color || 'var(--blue)'}"></div>
                </div>
            </div>
        `).join('');
    } catch (e) { console.error(e); }
}

async function renderRecentPayments() {
    const tb = document.getElementById('tbRecentPayments');
    if (!tb) return;
    try {
        let payments = [];
        try { payments = await PaymentService.getAllForStats(); } catch(e) {}
        
        if (!payments.length) {
            tb.innerHTML = '<tr><td colspan="4" class="empty">No hay pagos registrados</td></tr>';
            return;
        }

        const recent = payments.slice(-5).reverse();
        tb.innerHTML = recent.map(p => `
            <tr>
                <td><b>${p.client_name || 'Cliente'}</b></td>
                <td style="color: var(--green); font-weight: 700;">S/ ${p.amount}</td>
                <td><span class="pill p-gr">${p.method}</span></td>
                <td><button class="ib" title="Ver recibo" onclick="openReportBoleta(${p.id})"><i data-lucide="eye" size="14"></i></button></td>
            </tr>
        `).join('');
        lucide.createIcons();
    } catch (e) { console.error(e); }
}

// Variable global para almacenar el mes actual del Dashboard
window.currentDashboardMonth = null;

async function initDashboardMonth() {
    if (!window.currentDashboardMonth) {
        const now = new Date();
        window.currentDashboardMonth = { month: now.getMonth(), year: now.getFullYear() };
    }
}

async function changeDashboardMonth(offset) {
    await initDashboardMonth();
    window.currentDashboardMonth.month += offset;
    
    if (window.currentDashboardMonth.month > 11) {
        window.currentDashboardMonth.month = 0;
        window.currentDashboardMonth.year += 1;
    } else if (window.currentDashboardMonth.month < 0) {
        window.currentDashboardMonth.month = 11;
        window.currentDashboardMonth.year -= 1;
    }
    
    await renderCalendar();
}

async function renderCalendar() {
    const grid = document.getElementById('calGridDash');
    if (!grid) return;
    
    await initDashboardMonth();
    const { month, year } = window.currentDashboardMonth;
    
    const now = new Date();
    const names = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    document.getElementById('calMonth').textContent = `${names[month]} ${year}`;

    const first = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();
    
    let html = ['DO', 'LU', 'MA', 'MI', 'JU', 'VI', 'SA'].map(d => `<div class="cd hd">${d}</div>`).join('');
    
    for (let i = 0; i < first; i++) html += '<div class="cd"></div>';

    try {
        const clients = await ClientService.getAllForStats();
        const dueByDay = new Map();

        clients.forEach((c) => {
            if (String(c.status || '').toLowerCase() === 'suspendido') return;
            
            // Usar payment_day si está definido (1-31), sino usar el día de due_date
            let paymentDay = Number(c.payment_day);
            if (!paymentDay || paymentDay < 1 || paymentDay > 31) {
                const dueDate = parseDateValue(c.due_date);
                if (!dueDate) return;
                paymentDay = dueDate.getDate();
            }
            
            // El día de pago recurrente aparece en todos los meses
            if (paymentDay >= 1 && paymentDay <= days) {
                const list = dueByDay.get(paymentDay) || [];
                list.push({
                    name: c.name || 'Cliente',
                    plan: c.plan_name || 'Sin plan'
                });
                dueByDay.set(paymentDay, list);
            }
        });

        for (let d = 1; d <= days; d++) {
            let cls = 'cd';
            if (d === now.getDate() && now.getMonth() === month && now.getFullYear() === year) cls += ' today';
            if (dueByDay.has(d)) cls += ' due';

            let attrs = '';
            if (dueByDay.has(d)) {
                const details = dueByDay.get(d)
                    .map(item => `${item.name} - ${item.plan}`)
                    .join('\n');
                const safeDetails = details
                    .replace(/&/g, '&amp;')
                    .replace(/"/g, '&quot;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/\n/g, '&#10;');
                attrs = ` title="${safeDetails}"`;
            }

            html += `<div class="${cls}"${attrs}>${d}</div>`;
        }
        grid.innerHTML = html;
    } catch (e) {
        console.error('Error renderCalendar:', e);
        grid.innerHTML = '<div style="grid-column: 1/-1; padding: 1rem; color: var(--text2);">Error al cargar calendario</div>';
    }
}

async function renderReportCalendar() {
    const grid = document.getElementById('calGridReport');
    const title = document.getElementById('reportCalMonth');
    if (!grid || !title) return;

    if (!currentReportCalendarMonth) {
        const now = new Date();
        const reportMonthToInput = document.getElementById('reportMonthTo');
        const rawMonth = String(reportMonthToInput?.value || '').trim();
        const [yearText, monthText] = rawMonth.split('-');
        const parsedYear = Number(yearText);
        const parsedMonth = Number(monthText);

        if (Number.isInteger(parsedYear) && Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12) {
            currentReportCalendarMonth = { year: parsedYear, month: parsedMonth - 1 };
        } else {
            currentReportCalendarMonth = { year: now.getFullYear(), month: now.getMonth() };
        }
    }

    const month = currentReportCalendarMonth.month;
    const year = currentReportCalendarMonth.year;
    const names = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    title.textContent = `${names[month]} ${year}`;

    const first = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();

    let html = ['DO', 'LU', 'MA', 'MI', 'JU', 'VI', 'SA'].map(d => `<div class="cd hd">${d}</div>`).join('');
    for (let i = 0; i < first; i++) html += '<div class="cd"></div>';

    try {
        const payments = await PaymentService.getAllForStats() || [];
        const paymentsByDay = new Map();

        payments.forEach((p) => {
            const paidDate = parseDateValue(p.payment_date);
            if (!paidDate) return;
            
            // Solo contar pagos del mes actual
            if (paidDate.getMonth() !== month || paidDate.getFullYear() !== year) return;
            
            const day = paidDate.getDate();
            const list = paymentsByDay.get(day) || [];
            list.push({ 
                name: p.client_name || 'Cliente', 
                amount: Number(p.amount || 0),
                method: p.method || 'N/A',
                receipt_number: p.receipt_number || `B-${String(p.id).padStart(4, '0')}`,
                id: p.id
            });
            paymentsByDay.set(day, list);
        });

        for (let d = 1; d <= days; d++) {
            let cls = 'cd';
            if (paymentsByDay.has(d)) cls += ' paid';

            let attrs = '';
            if (paymentsByDay.has(d)) {
                attrs = ` style="cursor: pointer;" onclick="selectReportDay(${year}, ${month}, ${d})" data-day="${d}"`;
            }

            html += `<div class="${cls}"${attrs}>${d}</div>`;
        }

        grid.innerHTML = html;
        
        // Guardar paymentsByDay para usar en selectReportDay
        window.currentReportPaymentsByDay = paymentsByDay;
        window.currentReportCalendarYear = year;
        window.currentReportCalendarMonth = currentReportCalendarMonth;
    } catch (e) {
        console.error('Error renderReportCalendar:', e);
        grid.innerHTML = '<div style="grid-column: 1/-1; padding: 1rem; color: var(--text2);">Error al cargar calendario</div>';
    }
}

function selectReportDay(year, month, day) {
    const paymentsByDay = window.currentReportPaymentsByDay || new Map();
    const payments = paymentsByDay.get(day) || [];
    
    const reportDayTitle = document.getElementById('reportDayTitle');
    const reportDaySubtitle = document.getElementById('reportDaySubtitle');
    const reportDayDetails = document.getElementById('reportDayDetails');
    const reportDayTotal = document.getElementById('reportDayTotal');
    
    if (!reportDayTitle || !reportDaySubtitle || !reportDayDetails || !reportDayTotal) return;

    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const dateStr = `${day} de ${monthNames[month]} de ${year}`;

    reportDayTitle.textContent = `Pagos - ${dateStr}`;
    
    if (!payments.length) {
        reportDaySubtitle.textContent = 'No hay pagos registrados para este día';
        reportDayDetails.innerHTML = '<div class="empty" style="padding: 1rem;">Sin pagos</div>';
        reportDayTotal.textContent = 'S/ 0.00';
        return;
    }

    reportDaySubtitle.textContent = `${payments.length} pago(s) registrado(s)`;

    let totalDay = 0;
    const detailsHtml = payments.map((p) => {
        const amount = Number.isFinite(p.amount) ? p.amount : Number(p.amount || 0);
        totalDay += amount;
        return `
            <div style="padding: 0.8rem; background: rgba(255,255,255,.03); border-radius: 12px; border: 1px solid var(--border); margin-bottom: 0.8rem;">
                <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 0.5rem;">
                    <div>
                        <div style="font-weight: 600; color: var(--text);">${p.name}</div>
                        <div style="font-size: 0.85rem; color: var(--text2);">Boleta: ${p.receipt_number}</div>
                    </div>
                    <div style="text-align: right; font-weight: 700; color: var(--green);">S/ ${amount.toFixed(2)}</div>
                </div>
                <div style="font-size: 0.85rem; color: var(--text2);">Método: <span style="color: var(--text);">${p.method}</span></div>
            </div>
        `;
    }).join('');

    reportDayDetails.innerHTML = detailsHtml;
    reportDayTotal.textContent = `S/ ${totalDay.toFixed(2)}`;
}

function changeReportCalendarMonth(offset) {
    if (!Number.isInteger(offset) || offset === 0) return;

    if (!currentReportCalendarMonth) {
        const now = new Date();
        currentReportCalendarMonth = { year: now.getFullYear(), month: now.getMonth() };
    }

    let nextMonth = currentReportCalendarMonth.month + offset;
    let nextYear = currentReportCalendarMonth.year;

    if (nextMonth > 11) {
        nextMonth = 0;
        nextYear += 1;
    } else if (nextMonth < 0) {
        nextMonth = 11;
        nextYear -= 1;
    }

    currentReportCalendarMonth = { year: nextYear, month: nextMonth };
    renderReportCalendar();
}

// ==================== MOROSIDAD Y DEUDAS ====================
// Analiza clientes + pagos reales contra la fecha actual (Lima) para clasificar
// quiénes no pagan, cuánto deben y desde cuándo.

let debtorsCache = [];
let debtorsSourceCache = null; // { clients, payments } para filtrar sin volver a pedir todo
let debtorsFilterTerm = ''; // término de la búsqueda global aplicado a la tabla
const DEBTORS_PER_PAGE = 10;

// Dibuja solo la pagina visible de la tabla de morosos (el resumen de KPIs sigue
// calculado sobre todos los deudores).
function renderDebtorsPage(page = 1, limit = null) {
    const tb = document.getElementById('tbDebtors');
    const pager = document.getElementById('debtorsPagination');
    if (!tb) return;

    const stateKey = 'debtors';
    if (!currentPaginationState[stateKey]) currentPaginationState[stateKey] = { page: 1, limit: DEBTORS_PER_PAGE };
    const state = currentPaginationState[stateKey];
    if (limit) state.limit = limit;

    const totalItems = debtorsCache.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / state.limit));
    state.page = Math.min(Math.max(1, Number(page) || 1), totalPages);

    const start = (state.page - 1) * state.limit;
    const rows = debtorsCache.slice(start, start + state.limit);        if (!rows.length) {
        const emptyMessage = debtorsFilterTerm
            ? `Sin resultados para «${debtorsFilterTerm}»`
            : 'Sin moras — todos los clientes están al día 🎉';
        tb.innerHTML = `<tr><td colspan="7" class="empty">${emptyMessage}</td></tr>`;
        if (pager) pager.innerHTML = '';
        return;
    }

    tb.innerHTML = rows.map(d => {
        const levelPill = d.level === 'critica' ? '<span class="pill p-r">Crítica</span>'
            : d.level === 'grave' ? '<span class="pill p-a">Grave</span>'
            : '<span class="pill p-b">Leve</span>';

        const lastPayLabel = d.daysSinceLastPay === null
            ? '<span style="color: var(--red);">Nunca</span>'
            : `hace ${d.daysSinceLastPay}d`;

        return `
            <tr>
                <td><b class="cl-name-link" onclick="openClientHistory(${d.id})" title="Ver historial de pagos y deuda">${d.name}</b></td>
                <td><span class="pill p-gr">${d.plan}</span></td>
                <td>${formatearFechaSoloDia(d.dueDate)}</td>
                <td style="color: var(--red); font-weight: 700;">${d.daysOverdue}d</td>
                <td>${lastPayLabel}</td>
                <td style="font-weight: 700; color: var(--red);">S/ ${d.debt.toFixed(2)}</td>
                <td>${levelPill}</td>
            </tr>
        `;
    }).join('');

    if (typeof lucide !== 'undefined') lucide.createIcons();

    if (pager) {
        if (totalItems <= state.limit) {
            pager.innerHTML = '';
        } else {
            renderPagination('debtorsPagination', {
                key: stateKey,
                currentPage: state.page,
                totalPages,
                totalItems,
                limit: state.limit,
                onPageChange: (p, l) => renderDebtorsPage(p, l)
            });
        }
    }
}

async function renderDebtorsStats(refresh = true) {
    const tb = document.getElementById('tbDebtors');
    if (!tb) return;

    try {
        // refresh = true vuelve a pedir los datos al servidor; false reutiliza lo ya
        // cargado (la búsqueda de la barra superior solo filtra en el cliente).
        if (refresh || !debtorsSourceCache) {
            const [clients, payments] = await Promise.all([
                ClientService.getAllForStats(),
                PaymentService.getAllForStats().catch(() => [])
            ]);
            debtorsSourceCache = { clients, payments };
        }

        const { clients, payments } = debtorsSourceCache;

        const todayYmd = getTodayInLimaYmd();
        const today = normalizeToMidday(todayYmd);

        // Último pago registrado por cliente (por fecha de pago)
        const lastPaymentByClient = new Map();
        for (const p of payments) {
            const cid = String(p.client_id);
            const prev = lastPaymentByClient.get(cid);
            const payDate = normalizeToMidday(p.payment_date);
            if (!prev || (payDate && prev.payDate && payDate > prev.payDate)) {
                lastPaymentByClient.set(cid, { payDate, amount: Number(p.amount || 0), date: p.payment_date });
            }
        }

        // Clasificar cada cliente según su fecha de vencimiento y su historial de pagos
        let debtors = [];
        for (const c of clients) {
            if (c.status === 'suspendido') continue; // los suspendidos se gestionan aparte

            const due = normalizeToMidday(c.due_date);
            if (!due) continue;

            const daysOverdue = Math.floor((today - due) / (1000 * 60 * 60 * 24));
            const monthly = Number(c.monthly_amount || 0);

            // Solo interesan los que ya vencieron
            if (daysOverdue <= 0) continue;

            // Meses completos de atraso (cada vencimiento incumplido = 1 mensualidad)
            const monthsOverdue = Math.max(1, Math.floor(daysOverdue / 30));
            const debt = monthly * monthsOverdue;

            const last = lastPaymentByClient.get(String(c.id));
            const daysSinceLastPay = last?.payDate ? Math.floor((today - last.payDate) / (1000 * 60 * 60 * 24)) : null;

            // Severidad: leve (1-15d), grave (16-30d), crítica (>30d)
            let level = 'leve';
            if (daysOverdue > 30) level = 'critica';
            else if (daysOverdue > 15) level = 'grave';

            debtors.push({
                id: c.id,
                name: c.name,
                dni: c.dni,
                phone: c.phone,
                plan: c.plan_name || '—',
                monthly,
                dueDate: c.due_date,
                daysOverdue,
                monthsOverdue,
                debt,
                lastPayment: last?.date || null,
                daysSinceLastPay,
                level
            });
        }

        debtors.sort((a, b) => b.daysOverdue - a.daysOverdue);

        // Búsqueda global de la barra superior: filtra por nombre, DNI, celular,
        // plan, severidad, vencimiento, días de atraso y deuda.
        const searchTerm = normalizeSearchText(globalClientSearch);
        if (searchTerm) {
            debtors = debtors.filter((d) => normalizeSearchText([
                d.name,
                d.dni,
                d.phone,
                d.plan,
                d.level,
                d.dueDate,
                d.daysOverdue,
                d.debt
            ].join(' ')).includes(searchTerm));
        }

        debtorsFilterTerm = searchTerm ? String(globalClientSearch).trim() : '';

        const filterInfo = document.getElementById('debtorsFilterInfo');
        if (filterInfo) {
            filterInfo.textContent = searchTerm
                ? ` · Filtrando por «${String(globalClientSearch).trim()}»: ${debtors.length} resultado(s)`
                : '';
        }

        const totalDebt = debtors.reduce((s, d) => s + d.debt, 0);
        const criticos = debtors.filter(d => d.level === 'critica').length;
        const graves = debtors.filter(d => d.level === 'grave').length;
        const leves = debtors.filter(d => d.level === 'leve').length;

        // KPIs superiores
        const kpis = document.getElementById('debtorsKpis');
        if (kpis) {
            kpis.innerHTML = `
                <div class="report-kpi">
                    <span class="report-kpi-lbl">Deudores</span>
                    <strong style="color: var(--amber);">${debtors.length}</strong>
                </div>
                <div class="report-kpi">
                    <span class="report-kpi-lbl">Deuda total</span>
                    <strong style="color: var(--red);">S/ ${totalDebt.toFixed(2)}</strong>
                </div>
                <div class="report-kpi">
                    <span class="report-kpi-lbl">Críticos (+30d)</span>
                    <strong style="color: var(--red);">${criticos}</strong>
                </div>
                <div class="report-kpi">
                    <span class="report-kpi-lbl">Graves (16-30d)</span>
                    <strong style="color: var(--amber);">${graves}</strong>
                </div>
                <div class="report-kpi">
                    <span class="report-kpi-lbl">Leves (1-15d)</span>
                    <strong style="color: var(--blue);">${leves}</strong>
                </div>
            `;
        }

        // Tabla de deudores: se guarda el listado completo y se dibuja paginado
        debtorsCache = debtors;
        const stateKey = 'debtors';
        if (!currentPaginationState[stateKey]) currentPaginationState[stateKey] = { page: 1, limit: DEBTORS_PER_PAGE };
        renderDebtorsPage(currentPaginationState[stateKey].page);
    } catch (e) {
        console.error('Error renderDebtorsStats:', e);
        debtorsCache = [];
        const tb = document.getElementById('tbDebtors');
        if (tb) tb.innerHTML = '<tr><td colspan="7" class="empty">Error cargando morosidad</td></tr>';
        const pager = document.getElementById('debtorsPagination');
        if (pager) pager.innerHTML = '';
    }
}
window.renderDebtorsStats = renderDebtorsStats;

// ==================== MODAL: PROXIMOS VENCIMIENTOS ====================
// Lista TODOS los clientes con su fecha de pago, los dias que faltan (o de atraso)
// y su estado de cobranza. Se abre desde la tarjeta "Por vencer (4 dias)".

let upcomingAllCache = [];
let upcomingSearchTerm = '';
const UPCOMING_PER_PAGE = 10;

const UPCOMING_STATE_STYLES = {
    'Pagado': 'p-g',
    'Por vencer': 'p-a',
    'Vencido': 'p-r',
    'Pendiente': 'p-b',
    'Suspendido': 'p-gr',
    'Sin fecha': 'p-gr'
};

// Estado de cobranza: suspendido > vencido > pagado > por vencer > pendiente
function resolveDueState(client, lastCycleEndYmd) {
    const suspended = String(client.status || '').toLowerCase() === 'suspendido';
    const due = normalizeToYmdFront(client.due_date);
    const days = due ? getDiffInDays(due, getTodayInLimaYmd()) : null;

    let state = 'Pendiente';
    if (suspended) state = 'Suspendido';
    else if (days === null) state = 'Sin fecha';
    else if (days < 0) state = 'Vencido';
    else if (lastCycleEndYmd && due && lastCycleEndYmd >= due) state = 'Pagado';
    else if (days <= 4) state = 'Por vencer';

    return { suspended, due, days, state };
}

function buildUpcomingRows(clients, payments) {
    const clientById = new Map(clients.map((c) => [String(c.id), c]));
    const lastCycleEndByClient = new Map();
    const lastPaymentByClient = new Map();

    // Cierre del ultimo ciclo pagado por cliente (dia de instalacion -> mismo dia del mes siguiente)
    payments.forEach((payment) => {
        const client = clientById.get(String(payment.client_id));
        if (!client) return;

        const cid = String(client.id);
        const payYmdForLast = normalizeToYmdFront(payment.payment_date);
        if (payYmdForLast && (!lastPaymentByClient.has(cid) || payYmdForLast > lastPaymentByClient.get(cid))) {
            lastPaymentByClient.set(cid, payYmdForLast);
        }

        const anchor = normalizeToYmdFront(client.installation_date) || normalizeToYmdFront(client.due_date);
        const payYmd = normalizeToYmdFront(payment.payment_date);
        if (!anchor || !payYmd) return;

        const cycle = calculateBillingCycleFront(payYmd, anchor);
        if (!cycle) return;

        const prev = lastCycleEndByClient.get(cid);
        if (!prev || cycle.endDate > prev) lastCycleEndByClient.set(cid, cycle.endDate);
    });

    const rows = clients.map((client) => {
        const info = resolveDueState(client, lastCycleEndByClient.get(String(client.id)) || null);

        return {
            id: client.id,
            name: client.name,
            dni: client.dni,
            phone: client.phone,
            plan: client.plan_name || '—',
            planColor: client.plan_color || 'var(--text3)',
            dueYmd: info.due,
            days: info.days,
            suspended: info.suspended,
            state: info.state,
            lastPaymentYmd: lastPaymentByClient.get(String(client.id)) || normalizeToYmdFront(client.last_payment_date)
        };
    });

    // Primero los atrasados y los que vencen antes; los suspendidos al final
    rows.sort((a, b) => {
        if (a.suspended !== b.suspended) return a.suspended ? 1 : -1;
        const daysA = a.days === null ? 99999 : a.days;
        const daysB = b.days === null ? 99999 : b.days;
        if (daysA !== daysB) return daysA - daysB;
        return String(a.name || '').localeCompare(String(b.name || ''));
    });

    return rows;
}

function upcomingDaysLabel(row) {
    if (row.days === null) return '<span style="color: var(--text3);">—</span>';
    if (row.days < 0) return `<span style="color: var(--red); font-weight: 700;">Venció ${Math.abs(row.days)}d</span>`;
    if (row.days === 0) return '<span style="color: var(--amber); font-weight: 700;">Hoy</span>';
    const color = row.days <= 4 ? 'var(--amber)' : 'var(--text2)';
    return `<span style="color: ${color}; font-weight: 700;">En ${row.days}d</span>`;
}

function renderUpcomingModalPage(page = 1, limit = null) {
    const tbody = document.getElementById('tbUpcomingAll');
    if (!tbody) return;

    const stateKey = 'upcomingAll';
    if (!currentPaginationState[stateKey]) currentPaginationState[stateKey] = { page: 1, limit: UPCOMING_PER_PAGE };
    const state = currentPaginationState[stateKey];
    if (limit) state.limit = limit;

    const term = normalizeSearchText(upcomingSearchTerm);
    const filtered = term
        ? upcomingAllCache.filter((row) => normalizeSearchText([row.name, row.dni, row.phone, row.plan].join(' ')).includes(term))
        : upcomingAllCache;

    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / state.limit));
    state.page = Math.min(Math.max(1, Number(page) || 1), totalPages);

    const start = (state.page - 1) * state.limit;
    const rows = filtered.slice(start, start + state.limit);

    const summary = document.getElementById('upcomingSummary');
    if (summary) {
        const countByState = (name) => filtered.filter((row) => row.state === name).length;
        const sinFecha = countByState('Sin fecha');
        summary.textContent = `${totalItems} cliente(s) · ${countByState('Vencido')} vencidos · ${countByState('Por vencer')} por vencer · ${countByState('Pagado')} pagados · ${countByState('Suspendido')} suspendidos${sinFecha ? ` · ${sinFecha} sin fecha` : ''}`;
    }

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty">${term ? `Sin resultados para «${String(upcomingSearchTerm).trim()}»` : 'No hay clientes registrados'}</td></tr>`;
    } else {
        tbody.innerHTML = rows.map((row) => {
            const lastPayLabel = row.lastPaymentYmd
                ? `${formatearFechaCorta(row.lastPaymentYmd)} <span style="color: var(--text3);">· hace ${Math.max(0, getDiffInDays(getTodayInLimaYmd(), row.lastPaymentYmd))}d</span>`
                : '<span style="color: var(--red);">Nunca</span>';
            const canSend = !row.suspended && row.phone;

            return `
                <tr>
                    <td>
                        <b class="cl-name-link" onclick="openClientHistory(${row.id})" title="Ver historial de pagos y deuda">${row.name || 'Cliente'}</b>
                        <div class="cl-sub">${row.dni || 'Sin DNI'} · ${row.phone || 'Sin celular'}</div>
                    </td>
                    <td><span class="pill" style="background: ${row.planColor}18; color: ${row.planColor}; border: 1px solid ${row.planColor}30;">${row.plan}</span></td>
                    <td style="white-space: nowrap;">${row.dueYmd ? formatearFechaSoloDia(row.dueYmd) : '—'}</td>
                    <td style="white-space: nowrap;">${upcomingDaysLabel(row)}</td>
                    <td style="white-space: nowrap;">${lastPayLabel}</td>
                    <td><span class="pill ${UPCOMING_STATE_STYLES[row.state] || 'p-gr'}">${row.state}</span></td>
                    <td style="text-align: center;">
                        <button class="ib" title="${canSend ? 'Enviar recordatorio' : 'Cliente suspendido'}" onclick="sendWhatsApp(${row.id})" ${canSend ? '' : 'disabled style="opacity:.45;cursor:not-allowed;"'}>${getWhatsAppIconSvg(14)}</button>
                    </td>
                </tr>
            `;
        }).join('');
    }

    if (typeof lucide !== 'undefined') lucide.createIcons();

    const pager = document.getElementById('upcomingPagination');
    if (!pager) return;

    if (totalItems <= state.limit) {
        pager.innerHTML = '';
        return;
    }

    renderPagination('upcomingPagination', {
        key: stateKey,
        currentPage: state.page,
        totalPages,
        totalItems,
        limit: state.limit,
        onPageChange: (p, l) => renderUpcomingModalPage(p, l)
    });
}

window.openUpcomingDueModal = async () => {
    const tbody = document.getElementById('tbUpcomingAll');
    const subtitle = document.getElementById('upcomingSubtitle');
    if (!tbody) return;

    upcomingSearchTerm = '';
    const searchInput = document.getElementById('upcomingSearch');
    if (searchInput) searchInput.value = '';

    if (subtitle) subtitle.textContent = 'Cargando clientes...';
    tbody.innerHTML = '<tr><td colspan="7" class="empty">Cargando clientes...</td></tr>';
    openMo('moUpcoming');

    try {
        const [clients, payments] = await Promise.all([
            ClientService.getAllForStats(),
            PaymentService.getAllForStats().catch(() => [])
        ]);

        upcomingAllCache = buildUpcomingRows(clients, payments);
        currentPaginationState['upcomingAll'] = { page: 1, limit: UPCOMING_PER_PAGE };

        if (subtitle) {
            subtitle.textContent = `${upcomingAllCache.length} clientes · días de pago y estado de cobranza`;
        }

        if (searchInput && !searchInput.dataset.bound) {
            searchInput.oninput = () => {
                upcomingSearchTerm = searchInput.value || '';
                renderUpcomingModalPage(1);
            };
            searchInput.dataset.bound = 'true';
        }

        renderUpcomingModalPage(1);
    } catch (error) {
        console.error('Error abriendo próximos vencimientos:', error);
        tbody.innerHTML = '<tr><td colspan="7" class="empty">No se pudo cargar la lista de clientes</td></tr>';
        notificar('Error', error.message || 'No se pudo cargar la lista de clientes', 'error');
    }
};

// ==================== HISTORIAL DEL CLIENTE (FICHA DE COBRANZA) ====================
// Reconstruye el libro de ciclos mensuales del cliente a partir de su fecha de
// instalacion: que meses pago, cuales quedaron impagos, cuanto debe realmente y
// con que comprobantes. Se abre al hacer click sobre el cliente.

window.pendingPayClientId = null;
let currentHistoryClientId = null;

const MAX_LEDGER_CYCLES = 36;

function getCycleStartYmd(year, month, day) {
    const safeYear = Number(year);
    const safeMonth = Number(month);
    const lastDay = new Date(safeYear, safeMonth, 0).getDate();
    const safeDay = Math.min(Math.max(Number(day) || 1, 1), lastDay);
    return `${safeYear}-${String(safeMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function shiftCycleMonth(year, month, offset) {
    const total = (Number(month) - 1) + Number(offset || 0);
    return {
        year: Number(year) + Math.floor(total / 12),
        month: ((total % 12) + 12) % 12 + 1
    };
}

function formatCycleLabel(year, month) {
    return `${MONTHS_ES_FULL[Number(month) - 1] || ''} ${year}`.trim();
}

function buildClientLedger(client, payments = []) {
    if (!client) return null;

    const todayYmd = getTodayInLimaYmd();
    const today = parseDateValue(todayYmd);
    if (!today) return null;

    const monthly = Number(client.monthly_amount || 0);
    const installYmd = normalizeToYmdFront(client.installation_date);
    const dueYmd = normalizeToYmdFront(client.due_date);
    const anchorYmd = installYmd || dueYmd;
    if (!anchorYmd) return null;

    const anchorDate = parseDateValue(anchorYmd);
    if (!anchorDate) return null;
    const cycleDay = anchorDate.getDate();

    const sortedPayments = [...payments].sort((a, b) =>
        String(a.payment_date || '').localeCompare(String(b.payment_date || ''))
    );

    // Cada pago se imputa al ciclo en el que fue registrado (misma regla del backend)
    const paidByCycle = new Map();
    sortedPayments.forEach((payment) => {
        const payYmd = normalizeToYmdFront(payment.payment_date);
        if (!payYmd) return;

        const cycle = calculateBillingCycleFront(payYmd, anchorYmd);
        if (!cycle) return;

        const entry = paidByCycle.get(cycle.cycleKey) || { amount: 0, count: 0, firstPaymentYmd: payYmd };
        entry.amount += Number(payment.amount || 0);
        entry.count += 1;
        if (payYmd < entry.firstPaymentYmd) entry.firstPaymentYmd = payYmd;
        paidByCycle.set(cycle.cycleKey, entry);
    });

    // Ciclo vigente: el que contiene la fecha de hoy segun el dia de instalacion
    const currentStartDate = parseDateValue(getCycleStartYmd(today.getFullYear(), today.getMonth() + 1, cycleDay));
    let current = { year: currentStartDate.getFullYear(), month: currentStartDate.getMonth() + 1 };
    if (currentStartDate > today) {
        current = shiftCycleMonth(current.year, current.month, -1);
    }

    // Desde que ciclo auditar: se arranca en el primer pago registrado (o en la
    // instalacion si nunca pago) para no inventar deuda anterior al uso del sistema.
    const firstPaymentYmd = sortedPayments.length ? normalizeToYmdFront(sortedPayments[0].payment_date) : null;
    const startSourceYmd = sortedPayments.length
        ? (firstPaymentYmd || dueYmd || installYmd)
        : (installYmd || dueYmd);
    const startSourceDate = parseDateValue(startSourceYmd);
    if (!startSourceDate) return null;

    let start = { year: startSourceDate.getFullYear(), month: startSourceDate.getMonth() + 1 };
    const spanMonths = (current.year - start.year) * 12 + (current.month - start.month);

    if (spanMonths < 0) {
        start = { ...current };
    } else if (spanMonths > MAX_LEDGER_CYCLES - 1) {
        start = shiftCycleMonth(current.year, current.month, -(MAX_LEDGER_CYCLES - 1));
    }

    const cycles = [];
    let cursor = { ...start };
    let guard = 0;

    while (guard < MAX_LEDGER_CYCLES + 12) {
        guard += 1;

        const startYmd = getCycleStartYmd(cursor.year, cursor.month, cycleDay);
        const next = shiftCycleMonth(cursor.year, cursor.month, 1);
        const endYmd = getCycleStartYmd(next.year, next.month, cycleDay);
        const key = `${cursor.year}-${String(cursor.month).padStart(2, '0')}`;

        const paid = paidByCycle.get(key) || null;
        const paidAmount = paid ? Number(paid.amount.toFixed(2)) : 0;
        const isCurrent = cursor.year === current.year && cursor.month === current.month;
        const isDue = endYmd <= todayYmd;

        let status;
        if (!paid) {
            status = isDue ? 'vencido' : 'pendiente';
        } else if (monthly > 0 && paidAmount + 0.009 < monthly) {
            status = 'parcial';
        } else {
            status = 'pagado';
        }

        const debt = (isDue && status !== 'pagado')
            ? Math.max(0, Number((monthly - paidAmount).toFixed(2)))
            : 0;

        cycles.push({
            key,
            year: cursor.year,
            month: cursor.month,
            startYmd,
            endYmd,
            paidAmount,
            paymentCount: paid ? paid.count : 0,
            firstPaymentYmd: paid ? paid.firstPaymentYmd : null,
            isCurrent,
            isDue,
            status,
            debt
        });

        if (isCurrent) break;
        cursor = next;
    }

    const overdueCycles = cycles.filter((cycle) => cycle.debt > 0);
    const pendingCycles = cycles.filter((cycle) => cycle.status === 'pendiente' || (cycle.status === 'parcial' && !cycle.isDue));
    const paidCycles = cycles.filter((cycle) => cycle.paymentCount > 0);
    const oldestOverdue = overdueCycles[0] || null;
    const lastPayment = sortedPayments.length ? sortedPayments[sortedPayments.length - 1] : null;
    const lastPaymentYmd = lastPayment ? normalizeToYmdFront(lastPayment.payment_date) : null;

    const onTimeCycles = paidCycles.filter((cycle) => cycle.firstPaymentYmd && cycle.firstPaymentYmd <= cycle.endYmd).length;
    const lateDelays = paidCycles
        .filter((cycle) => cycle.firstPaymentYmd && cycle.firstPaymentYmd > cycle.endYmd)
        .map((cycle) => getDiffInDays(cycle.firstPaymentYmd, cycle.endYmd));
    const avgDelayDays = lateDelays.length
        ? Math.round(lateDelays.reduce((sum, value) => sum + value, 0) / lateDelays.length)
        : 0;

    const currentCycle = cycles.find((cycle) => cycle.isCurrent) || null;

    return {
        anchorYmd,
        cycleDay,
        monthly,
        cycles,
        overdueCycles,
        pendingCycles,
        paidCycles,
        oldestOverdue,
        totalDebt: Number(overdueCycles.reduce((sum, cycle) => sum + cycle.debt, 0).toFixed(2)),
        pendingAmount: Number(pendingCycles.reduce((sum, cycle) => sum + Math.max(0, monthly - cycle.paidAmount), 0).toFixed(2)),
        totalPaid: Number(sortedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0).toFixed(2)),
        nextDueYmd: currentCycle ? currentCycle.endYmd : dueYmd,
        lastPayment,
        lastPaymentYmd,
        daysOverdue: oldestOverdue ? Math.max(0, getDiffInDays(todayYmd, oldestOverdue.endYmd)) : 0,
        daysSinceLastPayment: lastPaymentYmd ? Math.max(0, getDiffInDays(todayYmd, lastPaymentYmd)) : null,
        onTimeCycles,
        avgDelayDays,
        truncated: spanMonths > MAX_LEDGER_CYCLES - 1
    };
}

async function fetchClientPayments(clientId) {
    const all = [];
    let page = 1;

    while (page <= 10) {
        const result = await PaymentService.getAll({ clientId, page, limit: 100 });
        const rows = Array.isArray(result?.data) ? result.data : [];
        all.push(...rows);

        const totalPages = Number(result?.totalPages || 1);
        if (!rows.length || page >= totalPages) break;
        page += 1;
    }

    return all;
}

function histRow(label, value) {
    return `<div class="hist-row"><span class="hist-row-lbl">${label}</span><span class="hist-row-val">${value || '—'}</span></div>`;
}

function renderClientHistory(client, payments, plan, ledgerInput = null) {
    const ledger = ledgerInput || buildClientLedger(client, payments);
    const isSuspended = String(client.status || '').toLowerCase() === 'suspendido';
    const planColor = (plan && plan.color) || client.plan_color || 'var(--green)';

    const statusBadge = isSuspended
        ? '<span class="status-pill suspendido"><span class="status-dot"></span>SUSPENDIDO</span>'
        : ((ledger && ledger.totalDebt > 0)
            ? '<span class="status-pill vencido"><span class="status-dot"></span>VENCIDO</span>'
            : '<span class="status-pill pagado"><span class="status-dot"></span>AL DÍA</span>');

    const serviceRows = [
        histRow('Estado', statusBadge),
        histRow('Próximo vencimiento', formatearFechaSoloDia(ledger ? ledger.nextDueYmd : client.due_date)),
        histRow('Día de pago', client.payment_day ? `Día ${client.payment_day}` : '—'),
        histRow('Mensualidad', `S/ ${Number(client.monthly_amount || 0).toFixed(2)}`),
        histRow('Plan', `<span class="pill" style="background: ${planColor}20; color: ${planColor};">${(plan && plan.name) || client.plan_name || 'Sin plan'}</span>`)
    ].join('');

    const clientRows = [
        histRow('DNI / RUC', client.dni),
        histRow('Celular', client.phone),
        histRow('Dirección', client.address),
        histRow('Fecha de instalación', formatearFechaSoloDia(client.installation_date)),
        histRow('Tipo de instalación', client.installation_type)
    ].join('');

    const technicalRows = [
        histRow('Red WiFi', client.wifi_name),
        histRow('Clave WiFi', client.wifi_pass),
        histRow('Usuario de red', client.network_user),
        histRow('Clave de red', client.network_pass)
    ].join('');

    const suspensionBlock = isSuspended
        ? `
            <div class="hist-sec">
                <div class="hist-sec-title">Suspensión</div>
                ${histRow('Desde', formatearFechaSoloDia(client.suspended_at))}
                ${histRow('Hasta', client.suspended_until ? formatearFechaSoloDia(client.suspended_until) : 'Hasta reactivar')}
                ${histRow('Motivo', client.suspension_reason || 'No registrado')}
            </div>`
        : '';

    const planFeatures = plan && plan.features
        ? `<div class="hist-sec">
                <div class="hist-sec-title">Características del plan</div>
                <div class="hist-features">${String(plan.features).split(',').map((item) => `<span>${item.trim()}</span>`).join('')}</div>
           </div>`
        : '';

    if (!ledger) {
        return `${planFeatures}
            <div class="empty">El cliente no tiene fecha de instalación ni vencimiento para reconstruir sus ciclos de facturación.</div>`;
    }

    // KPIs
    const kpis = `
        <div class="hist-kpis">
            <div class="hist-kpi">
                <span class="hist-kpi-lbl">Meses impagos</span>
                <strong class="hist-kpi-val" style="color: ${ledger.overdueCycles.length ? 'var(--red)' : 'var(--green)'};">${ledger.overdueCycles.length}</strong>
                <span class="hist-kpi-sub">de ${ledger.cycles.length} ciclos revisados${ledger.truncated ? ' (últimos 36)' : ''}</span>
            </div>
            <div class="hist-kpi">
                <span class="hist-kpi-lbl">Deuda vencida</span>
                <strong class="hist-kpi-val" style="color: ${ledger.totalDebt > 0 ? 'var(--red)' : 'var(--green)'};">S/ ${ledger.totalDebt.toFixed(2)}</strong>
                <span class="hist-kpi-sub">${ledger.pendingAmount > 0 ? `+ S/ ${ledger.pendingAmount.toFixed(2)} del ciclo actual` : 'Sin cargos por vencer'}</span>
            </div>
            <div class="hist-kpi">
                <span class="hist-kpi-lbl">Total pagado</span>
                <strong class="hist-kpi-val" style="color: var(--green);">S/ ${ledger.totalPaid.toFixed(2)}</strong>
                <span class="hist-kpi-sub">${payments.length} comprobante${payments.length === 1 ? '' : 's'}</span>
            </div>
            <div class="hist-kpi">
                <span class="hist-kpi-lbl">Atraso actual</span>
                <strong class="hist-kpi-val" style="color: ${ledger.daysOverdue > 0 ? 'var(--amber)' : 'var(--green)'};">${ledger.daysOverdue > 0 ? `${ledger.daysOverdue} días` : '—'}</strong>
                <span class="hist-kpi-sub">${ledger.oldestOverdue ? `desde ${formatearFechaCorta(ledger.oldestOverdue.endYmd)}` : 'Al día'}</span>
            </div>
            <div class="hist-kpi">
                <span class="hist-kpi-lbl">Último pago</span>
                <strong class="hist-kpi-val" style="font-size: .95rem;">${ledger.lastPaymentYmd ? formatearFechaCorta(ledger.lastPaymentYmd) : 'Sin pagos'}</strong>
                <span class="hist-kpi-sub">${ledger.daysSinceLastPayment === null ? 'Nunca pagó' : `hace ${ledger.daysSinceLastPayment} días`}</span>
            </div>
            <div class="hist-kpi">
                <span class="hist-kpi-lbl">Puntualidad</span>
                <strong class="hist-kpi-val" style="font-size: .95rem;">${ledger.paidCycles.length ? `${ledger.onTimeCycles}/${ledger.paidCycles.length} a tiempo` : '—'}</strong>
                <span class="hist-kpi-sub">${ledger.avgDelayDays > 0 ? `Se atrasa ${ledger.avgDelayDays} días en promedio` : 'Paga dentro del plazo'}</span>
            </div>
        </div>`;

    // Libro de ciclos
    const cycleChips = ledger.cycles.map((cycle) => {
        const cls = cycle.status === 'pagado'
            ? 'paid'
            : (cycle.status === 'parcial' ? 'partial' : (cycle.isDue ? 'late' : 'current'));

        const statusText = cycle.status === 'pagado'
            ? 'Pagado'
            : (cycle.status === 'parcial'
                ? `Parcial S/ ${cycle.paidAmount.toFixed(2)}`
                : (cycle.isDue ? 'No pagado' : 'Aún no vence'));

        const amountText = cycle.debt > 0
            ? `Debe S/ ${cycle.debt.toFixed(2)}`
            : (cycle.paidAmount > 0 ? `Pagó S/ ${cycle.paidAmount.toFixed(2)}` : `S/ ${ledger.monthly.toFixed(2)}`);

        return `
            <div class="hist-cyc ${cls}">
                <div class="hist-cyc-m">${formatCycleLabel(cycle.year, cycle.month)}${cycle.isCurrent ? ' <small>· actual</small>' : ''}</div>
                <div class="hist-cyc-r">${formatearFechaCorta(cycle.startYmd)} → ${formatearFechaCorta(cycle.endYmd)}</div>
                <div class="hist-cyc-s">${statusText}</div>
                <div class="hist-cyc-a">${amountText}</div>
            </div>
        `;
    }).join('');

    // El historial de pagos se dibuja con renderHistoryPaymentsPage (paginado)

    return `
        <div class="hist-wrap">
            <div class="hist-col">
                <div class="hist-sec">
                    <div class="hist-sec-title">Estado de cobranza</div>
                    ${serviceRows}
                </div>
                <div class="hist-sec">
                    <div class="hist-sec-title">Datos del cliente</div>
                    ${clientRows}
                </div>
                <div class="hist-sec">
                    <div class="hist-sec-title">Datos técnicos</div>
                    ${technicalRows}
                </div>
                ${suspensionBlock}
                ${planFeatures}
            </div>
            <div class="hist-col">
                ${kpis}
                <div class="hist-sec">
                    <div class="hist-sec-title">Meses facturados (ciclo del día ${ledger.cycleDay})</div>
                    <div class="hist-cycles">${cycleChips}</div>
                </div>
                <div class="hist-sec" style="padding: 0;">
                    <div class="hist-sec-title" style="padding: 1rem 1.1rem 0 1.1rem;">Historial de pagos</div>
                    <div class="tw-wrap">
                        <table class="table-advanced" style="font-size: .8rem;">
                            <thead>
                                <tr>
                                    <th>FECHA</th>
                                    <th>CICLO</th>
                                    <th>MONTO</th>
                                    <th>MÉTODO</th>
                                    <th>COMPROBANTE</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody id="histPaymentsBody"></tbody>
                        </table>
                    </div>
                    <div class="hist-pager" id="histPagination"></div>
                </div>
            </div>
        </div>`;
}

let historyPaymentsCache = [];
let historyPaymentsAnchorYmd = null;
const HISTORY_PAYMENTS_PER_PAGE = 8;

function historyPaymentRowHtml(payment) {
    const receiptNumber = payment.receipt_number || `B-${String(payment.id).padStart(4, '0')}`;
    const payYmd = normalizeToYmdFront(payment.payment_date);
    const payCycle = payYmd && historyPaymentsAnchorYmd
        ? calculateBillingCycleFront(payYmd, historyPaymentsAnchorYmd)
        : null;
    const cycleLabel = payCycle ? formatCycleLabel(payCycle.cycleYear, payCycle.cycleMonth) : '—';

    return `
        <tr>
            <td style="white-space: nowrap;">${formatearFechaConHora(payment.payment_date)}</td>
            <td><span class="pill p-b">${cycleLabel}</span></td>
            <td style="color: var(--green); font-weight: 800;">S/ ${Number(payment.amount || 0).toFixed(2)}</td>
            <td><span class="pill p-gr">${payment.method || '—'}</span></td>
            <td><span class="pill p-gr">${receiptNumber}</span></td>
            <td style="text-align: center;">
                <button class="ib" title="Ver boleta" onclick="openReportBoleta(${payment.id})"><i data-lucide="file-text" size="15"></i></button>
            </td>
        </tr>
    `;
}

// Dibuja solo la pagina visible del historial de pagos del cliente
function renderHistoryPaymentsPage(page = 1, limit = null) {
    const tbody = document.getElementById('histPaymentsBody');
    if (!tbody) return;

    const stateKey = 'histPayments';
    if (!currentPaginationState[stateKey]) currentPaginationState[stateKey] = { page: 1, limit: HISTORY_PAYMENTS_PER_PAGE };
    const state = currentPaginationState[stateKey];
    if (limit) state.limit = limit;

    const totalItems = historyPaymentsCache.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / state.limit));
    state.page = Math.min(Math.max(1, Number(page) || 1), totalPages);

    const start = (state.page - 1) * state.limit;
    const rows = historyPaymentsCache.slice(start, start + state.limit);

    tbody.innerHTML = rows.length
        ? rows.map(historyPaymentRowHtml).join('')
        : '<tr><td colspan="6" class="empty">Este cliente no tiene pagos registrados</td></tr>';

    if (typeof lucide !== 'undefined') lucide.createIcons();

    const pager = document.getElementById('histPagination');
    if (!pager) return;

    if (totalItems <= state.limit) {
        pager.innerHTML = '';
        return;
    }

    renderPagination('histPagination', {
        key: stateKey,
        currentPage: state.page,
        totalPages,
        totalItems,
        limit: state.limit,
        onPageChange: (p, l) => renderHistoryPaymentsPage(p, l)
    });
}

function bindHistoryFooter(clientId) {
    const btnEdit = document.getElementById('btnHistEdit');
    const btnWa = document.getElementById('btnHistWa');
    const btnPay = document.getElementById('btnHistPay');

    if (btnEdit) {
        btnEdit.onclick = () => {
            closeMo('moHist');
            editClient(clientId);
        };
    }

    if (btnWa) {
        btnWa.onclick = () => sendWhatsApp(clientId);
    }

    if (btnPay) {
        btnPay.onclick = () => goToRegisterPayment(clientId);
    }
}

window.openClientHistory = async (id) => {
    const body = document.getElementById('histBody');
    const title = document.getElementById('histTitle');
    const subtitle = document.getElementById('histSubtitle');
    if (!body) return;

    if (title) title.textContent = 'Historial del cliente';
    if (subtitle) subtitle.textContent = 'Cargando datos del cliente...';
    body.innerHTML = '<div class="empty">Cargando historial del cliente...</div>';
    openMo('moHist');

    try {
        const client = await ClientService.getById(id);
        if (!client) throw new Error('Cliente no encontrado');

        const [payments, plans] = await Promise.all([
            fetchClientPayments(id),
            PlanService.getAllForStats().catch(() => [])
        ]);

        const planList = Array.isArray(plans) ? plans : [];
        const plan = planList.find((item) => String(item.id) === String(client.plan_id)) || null;

        if (title) title.textContent = client.name || 'Cliente';
        if (subtitle) {
            subtitle.textContent = [client.dni || 'Sin DNI', client.phone || 'Sin celular', client.address || 'Sin dirección'].join(' · ');
        }

        const ledger = buildClientLedger(client, payments);
        currentHistoryClientId = client.id;
        historyPaymentsAnchorYmd = ledger ? ledger.anchorYmd : null;
        historyPaymentsCache = [...payments].sort((a, b) =>
            String(b.payment_date || '').localeCompare(String(a.payment_date || ''))
        );
        currentPaginationState['histPayments'] = { page: 1, limit: HISTORY_PAYMENTS_PER_PAGE };

        body.innerHTML = renderClientHistory(client, payments, plan, ledger);
        renderHistoryPaymentsPage(1);
        bindHistoryFooter(client.id);
        lucide.createIcons();
    } catch (error) {
        console.error('Error abriendo historial del cliente:', error);
        body.innerHTML = '<div class="empty">No se pudo cargar el historial del cliente</div>';
        notificar('Error', error.message || 'No se pudo cargar el historial del cliente', 'error');
    }
};

window.goToRegisterPayment = (clientId) => {
    window.pendingPayClientId = clientId;
    closeMo('moHist');
    if (typeof window.showPage === 'function') window.showPage('pagos');
};

async function renderStats() {
    try {
        const [clients, payments] = await Promise.all([
            ClientService.getAllForStats(),
            PaymentService.getAllForStats().catch(() => [])
        ]);

        const todayYmd = getTodayInLimaYmd();
        const currentMonth = todayYmd.slice(0, 7); // YYYY-MM

        // Días hasta el vencimiento: negativo = ya venció, null = sin fecha registrada
        const daysToDue = (client) => {
            if (!normalizeToMidday(client.due_date)) return null;
            return getDiffInDays(client.due_date, todayYmd);
        };

        // Los indicadores de cobranza se calculan desde due_date y los pagos reales, no
        // desde clients.status (que queda fijo en 'pagado' después del primer pago).
        const activos = clients.filter((c) => String(c.status || '').toLowerCase() !== 'suspendido');
        const vencidos = activos.filter((c) => { const d = daysToDue(c); return d !== null && d < 0; });
        const porVencer = activos.filter((c) => { const d = daysToDue(c); return d !== null && d >= 0 && d <= 4; });

        // Clientes con al menos un pago registrado en el mes en curso
        const pagadosEsteMes = new Set(
            payments
                .filter((p) => String(p.payment_date || '').slice(0, 7) === currentMonth)
                .map((p) => String(p.client_id))
        ).size;

        const setKpi = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        };

        setKpi('sT', clients.length);
        setKpi('sP', pagadosEsteMes);
        setKpi('sPe', porVencer.length);
        setKpi('sV', vencidos.length);

        // Calcular porcentaje para el círculo: clientes activos sin deuda vencida
        const alDia = activos.length - vencidos.length;
        const pct = clients.length ? Math.round((alDia / clients.length) * 100) : 0;
        const pctText = document.getElementById('circPct');
        if (pctText) pctText.textContent = pct + '%';
        
        const circEl = document.getElementById('circEl');
        if (circEl) {
            const r = 52, circ = 2 * Math.PI * r;
            const offset = circ * (1 - pct / 100);
            circEl.style.strokeDashoffset = offset;
        }
    } catch (error) {
        console.error('Error renderStats:', error);
    }
}

async function renderClients(targetId = 'tbClFull', page = 1) {
    const tb = document.getElementById(targetId);
    if (!tb) return;
    
    // Guardar página actual en estado global
    const stateKey = 'clients';
    if (!currentPaginationState[stateKey]) currentPaginationState[stateKey] = { page: 1, limit: 15 };
    currentPaginationState[stateKey].page = page;

    try {
        // Poblar select de planes si está vacío
        const filterPlan = document.getElementById('filterPlan');
        if (filterPlan && filterPlan.options.length <= 1) {
            const plans = await PlanService.getAll();
            filterPlan.innerHTML = '<option value="all">Todos los planes</option>' + 
                plans.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
        }

        // Obtener filtros actuales
        const activeTab = document.querySelector('#clientTabs .tab-btn.active');
        const statusFilter = activeTab ? activeTab.dataset.filter : 'todos';
        const planFilter = filterPlan ? filterPlan.value : 'all';
        const searchTerm = normalizeSearchText(globalClientSearch);
        
        const limit = currentPaginationState[stateKey].limit;

        // Llamar API con paginación
        const result = await ClientService.getAll({
            page,
            limit,
            search: searchTerm,
            statusFilter,
            planFilter
        });

        const clients = result.data;
        const { total, totalPages } = result;

        if (!clients.length) {
            tb.innerHTML = `<tr><td colspan="8" class="empty">No se encontraron clientes con estos filtros</td></tr>`;
            renderPagination('clientsPagination', {
                key: stateKey,
                currentPage: page,
                totalPages: 1,
                totalItems: 0,
                limit,
                onPageChange: (p, l) => renderClients(targetId, p)
            });
            return;
        }
        
        tb.innerHTML = clients.map((c, i) => {
            const firstLetter = c.name.charAt(0);
            const statusLabel = String(c.status || '').toLowerCase() === 'suspendido' ? 'suspendido' : 'activo';
            const planColor = c.plan_color || 'var(--text3)';
            const canSendReminder = statusLabel !== 'suspendido';
            
            // Índice global (considerando página)
            const globalIndex = (page - 1) * limit + i + 1;
            
            return `
                <tr>
                    <td style="text-align: center; color: var(--text3); font-size: 0.75rem;">${globalIndex}</td>
                    <td>
                        <div class="cl-cell cl-cell-link" onclick="openClientHistory(${c.id})" title="Ver historial de pagos, deuda y datos del plan">
                            <div class="cl-av" style="background: ${planColor}20; color: ${planColor}; border-color: ${planColor}40;">${firstLetter}</div>
                            <div class="cl-info">
                                <div class="cl-name">${c.name}</div>
                                <div class="cl-sub"><i data-lucide="map-pin" size="10"></i> ${c.address || 'Sin dirección'}</div>
                            </div>
                        </div>
                    </td>
                    <td>
                        <div class="cl-info">
                            <div class="cl-name" style="font-size: 0.8rem;">${c.dni}</div>
                            <div class="cl-sub"><i data-lucide="phone" size="10"></i> ${c.phone}</div>
                        </div>
                    </td>
                    <td>
                        <span class="pill" style="background: ${planColor}15; color: ${planColor}; border: 1px solid ${planColor}30;">
                            ${c.plan_name || 'Sin plan'}
                        </span>
                    </td>
                    <td style="text-align: center;">
                        <div style="font-weight: 800; color: var(--green);">S/ ${parseFloat(c.monthly_amount).toFixed(2)}</div>
                    </td>
                    <td style="text-align: center;">
                        <div class="cl-info">
                            <div class="cl-name" style="font-size: 0.8rem;">${formatearFechaCorta(c.due_date)}</div>
                            <div class="cl-sub">Día ${c.payment_day}</div>
                        </div>
                    </td>
                    <td style="text-align: center;">
                        <span class="status-pill ${statusLabel}">
                            <span class="status-dot"></span>
                            ${statusLabel.toUpperCase()}
                        </span>
                    </td>
                    <td>
                        <div class="act-btns">
                            <button class="act-btn wa" onclick="sendWhatsApp(${c.id})" title="${canSendReminder ? 'Enviar Recordatorio' : 'Servicio suspendido'}" ${canSendReminder ? '' : 'disabled style="opacity:.45;cursor:not-allowed;"'}>${getWhatsAppIconSvg(14)}</button>
                            <button class="act-btn hist" onclick="openClientHistory(${c.id})" title="Ver historial"><i data-lucide="history" size="14"></i></button>
                            <button class="act-btn edit" onclick="editClient(${c.id})" title="Editar"><i data-lucide="edit-3" size="14"></i></button>
                            <button class="act-btn del" onclick="deleteClient(${c.id})" title="Eliminar"><i data-lucide="trash-2" size="14"></i></button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
        lucide.createIcons();

        // Renderizar paginación
        renderPagination('clientsPagination', {
            key: stateKey,
            currentPage: page,
            totalPages,
            totalItems: total,
            limit,
            onPageChange: (p, l) => renderClients(targetId, p)
        });

    } catch (error) {
        console.error('Error renderClients:', error);
        tb.innerHTML = '<tr><td colspan="8" class="empty">Error al cargar clientes</td></tr>';
    }
}

async function applyGlobalSearchToActivePage() {
    const clientsPage = document.getElementById('page-clientes');
    const paymentsPage = document.getElementById('page-pagos');
    const reportsPage = document.getElementById('page-reportes');

    try {
        if (clientsPage && clientsPage.classList.contains('active') && typeof renderClients === 'function') {
            resetPagination('clients');
            await renderClients('tbClFull');
        }

        if (paymentsPage && paymentsPage.classList.contains('active') && typeof renderPaymentsPage === 'function') {
            resetPagination('payments');
            await renderPaymentsPage();
        }

        if (reportsPage && reportsPage.classList.contains('active') && typeof renderReports === 'function') {
            resetPagination('reports');
            await renderReports();
        }

        const morosidadPage = document.getElementById('page-morosidad');
        if (morosidadPage && morosidadPage.classList.contains('active') && typeof renderDebtorsStats === 'function') {
            resetPagination('debtors');
            await renderDebtorsStats(false);
        }
    } catch (error) {
        console.error('Error aplicando búsqueda global:', error);
    }
}


// Inicializar la app
function initApp() {
    const globalSearchInput = document.getElementById('globalSearchInput');
    if (globalSearchInput && !globalSearchInput.dataset.bound) {
        globalSearchInput.value = globalClientSearch;
        globalSearchInput.oninput = () => {
            clearTimeout(searchDebounceTimer);
            searchDebounceTimer = setTimeout(() => {
                globalClientSearch = String(globalSearchInput.value || '').trim();
                applyGlobalSearchToActivePage();
            }, 180);
        };
        globalSearchInput.dataset.bound = 'true';
    }

    const btnNC = document.getElementById('btnNC');
    if (btnNC) {
        btnNC.onclick = () => {
            const fCl = document.getElementById('fCl');
            if (fCl) {
                fCl.reset();
                const idInput = document.getElementById('clientId');
                if (idInput) idInput.value = '';
                const modalTitle = document.getElementById('clientModalTitle');
                if (modalTitle) modalTitle.textContent = 'Nuevo Cliente';
                if (fCl.payment_day) fCl.payment_day.value = '1';
                if (fCl.installation_date) fCl.installation_date.value = getTodayInLimaYmd();
                const clientStatus = document.getElementById('selClientStatus');
                if (clientStatus) clientStatus.value = 'activo';
                if (fCl.network_pass) fCl.network_pass.type = 'password';
                const btnToggleNetworkPass = document.getElementById('btnToggleNetworkPass');
                if (btnToggleNetworkPass) {
                    btnToggleNetworkPass.innerHTML = '<i data-lucide="eye" size="16"></i>';
                    lucide.createIcons();
                }
            }
            loadPlansToSelect();
            setClientModalTab('basicos');
            openMo('moCl');
        };
    }
    
    // Formulario de Cliente
    const fCl = document.getElementById('fCl');
    if (fCl) {
        fCl.setAttribute('novalidate', 'novalidate');

        const networkPassInput = document.getElementById('networkPassInput');
        const btnToggleNetworkPass = document.getElementById('btnToggleNetworkPass');
        if (networkPassInput && btnToggleNetworkPass) {
            btnToggleNetworkPass.onclick = () => {
                const show = networkPassInput.type === 'password';
                networkPassInput.type = show ? 'text' : 'password';
                btnToggleNetworkPass.innerHTML = show
                    ? '<i data-lucide="eye-off" size="16"></i>'
                    : '<i data-lucide="eye" size="16"></i>';
                lucide.createIcons();
            };
        }

        fCl.onsubmit = async (e) => {
            e.preventDefault();
            const formData = new FormData(fCl);
            const data = Object.fromEntries(formData);
            const id = data.id;

            if (!String(data.name || '').trim()) {
                notificar('Dato inválido', 'Debe ingresar el nombre del cliente.', 'error');
                return;
            }

            if (!String(data.dni || '').trim()) {
                notificar('Dato inválido', 'Debe ingresar DNI o RUC.', 'error');
                return;
            }

            if (!String(data.address || '').trim()) {
                notificar('Dato inválido', 'Debe ingresar la dirección.', 'error');
                return;
            }

            if (!String(data.phone || '').trim()) {
                notificar('Dato inválido', 'Debe ingresar el celular.', 'error');
                return;
            }

            if (!data.status) {
                data.status = 'activo';
            }

            // En clientes se maneja solo estado de servicio: activo/suspendido.
            data.status = data.status === 'suspendido' ? 'suspendido' : 'activo';

            if (!data.plan_id) {
                notificar('Dato inválido', 'Debe seleccionar un plan.', 'error');
                return;
            }

            if (!data.monthly_amount || Number(data.monthly_amount) <= 0) {
                notificar('Dato inválido', 'El monto mensual debe ser mayor a 0.', 'error');
                return;
            }

            data.payment_day = Number(data.payment_day);
            if (!data.payment_day || data.payment_day < 1 || data.payment_day > 28) {
                notificar('Dato inválido', 'El día de pago debe estar entre 1 y 28.', 'error');
                return;
            }

            try {
                if (id) {
                    await ClientService.update(id, data);
                    notificar('Éxito', 'Cliente actualizado correctamente', 'success');
                } else {
                    await ClientService.create(data);
                    notificar('Éxito', 'Cliente registrado correctamente', 'success');
                }
                closeMo('moCl');
                fCl.reset();
                // Limpiar el campo oculto id si existe
                const idInput = fCl.querySelector('input[name="id"]');
                if (idInput) idInput.value = '';
                
                if (typeof renderClients === 'function') renderClients('tbClFull');
                if (typeof renderStats === 'function') renderStats();
            } catch (err) { 
                notificar('Error', err.message || 'No se pudo guardar el cliente', 'error');
            }
        };
    }

    // Formulario de Pago
    const fPay = document.getElementById('fPay');
    if (fPay) {
        fPay.onsubmit = async (e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(fPay));
            if (!String(data.client_id || '').trim()) {
                notificar('Dato inválido', 'Debes seleccionar un cliente de la lista.', 'error');
                return;
            }
            if (!data.payment_date) data.payment_date = getTodayInDeviceYmd();
            data.payment_time = getCurrentTimeInDeviceHm();
            const payTimeInput = document.getElementById('payTime');
            if (payTimeInput) payTimeInput.value = data.payment_time;
            
            try {
                // Combinar fecha y hora en formato DATETIME
                const dateStr = data.payment_date; // formato: YYYY-MM-DD
                const timeStr = data.payment_time; // formato: HH:MM
                const datetimeStr = `${dateStr} ${timeStr}`; // formato: YYYY-MM-DD HH:MM
                
                // Validar que no haya pago en el mismo ciclo de facturación
                const clientId = String(data.client_id || '').trim();
                const clients = await ClientService.getAllForStats();
                const payments = await PaymentService.getAllForStats();
                const clientPayments = payments.filter((p) => String(p.client_id) === clientId);
                const client = clients.find((c) => String(c.id) === clientId);
                
                if (client && client.installation_date && clientPayments.length > 0) {
                    const currentCycle = calculateBillingCycleFront(dateStr, client.installation_date);

                    if (currentCycle) {
                        const hasPaymentInCycle = clientPayments.some((p) => {
                            const paymentDateYmd = normalizeToYmdFront(p.payment_date);
                            if (!paymentDateYmd) return false;

                            const paymentCycle = calculateBillingCycleFront(paymentDateYmd, client.installation_date);
                            return paymentCycle && paymentCycle.cycleKey === currentCycle.cycleKey;
                        });

                        if (hasPaymentInCycle) {
                            notificar('Pago duplicado', 'Este cliente ya tiene un pago registrado en este ciclo de facturación. Solo se permite un pago por ciclo.', 'error');
                            return;
                        }
                    }
                }
                
                // Enviar con el datetime combinado
                const paymentData = {
                    ...data,
                    payment_date: datetimeStr
                };
                delete paymentData.payment_time; // No es necesario enviar la hora por separado
                
                const response = await Api.post('/payments', paymentData);
                
                // Abrir vista previa de la boleta del pago recién creado
                if (response && response.id) {
                    await openReportBoleta(response.id);
                }
                
                fPay.reset();
                if (typeof renderPaymentsPage === 'function') renderPaymentsPage();
                if (typeof renderStats === 'function') renderStats();
                notificar('Pago registrado', 'El comprobante se guardó con éxito.', 'success');
            } catch (err) {
                // Si el error es por pago duplicado en el ciclo
                if (err.message && err.message.includes('DUPLICATE_PAYMENT_IN_CYCLE')) {
                    notificar('Pago duplicado', 'Este cliente ya tiene un pago registrado en este ciclo de facturación. Solo se permite un pago por ciclo.', 'error');
                } else {
                    notificar('Error', err.message || 'No se pudo registrar el pago.', 'error');
                }
            }
        };
    }

    // Formulario de Plan (Agregar/Editar)
    const fPlan = document.getElementById('fPlan');
    const planColor = document.getElementById('planColor');
    const planColorDot = document.getElementById('planColorDot');
    const planColorBar = document.getElementById('planColorBar');
    const colorPresets = document.getElementById('colorPresets');
    const btnCustomColor = document.getElementById('btnCustomColor');
    
    if (colorPresets && planColor) {
        colorPresets.querySelectorAll('.color-swatch:not(.custom-picker-btn)').forEach(swatch => {
            swatch.onclick = () => {
                const color = swatch.dataset.color;
                setCurrentPlanColor(color);
                colorPresets.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
                swatch.classList.add('active');
            };
        });

        if (btnCustomColor) {
            btnCustomColor.onclick = () => planColor.click();
            planColor.oninput = () => {
                setCurrentPlanColor(planColor.value);
                colorPresets.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
                btnCustomColor.classList.add('active');
            };
        }
    }

    if (fPlan) {
        fPlan.onsubmit = async (e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(fPlan));
            const planId = document.getElementById('planId').value;
            data.color = currentPlanColor;
            
            try {
                if (planId) {
                    await Api.put(`/plans/${planId}`, data);
                } else {
                    await Api.post('/plans', data);
                }
                closeMo('moPlan');
                fPlan.reset();
                document.getElementById('planId').value = '';
                if (typeof renderPlans === 'function') renderPlans();
                notificar('Plan guardado', planId ? 'El plan ha sido actualizado.' : 'Nuevo plan creado con éxito.', 'success');
            } catch (err) { 
                notificar('Error', 'No se pudo guardar el plan.', 'error');
            }
        };
    }

    // Cargar planes en el select del modal de clientes solo si ya hay sesión
    if (hasActiveSession()) {
        loadPlansToSelect();
    }

    // Reportes: filtros mensual y por cliente
    const reportMonthFromInput = document.getElementById('reportMonthFrom');
    const reportMonthToInput = document.getElementById('reportMonthTo');
    const defaultDate = getTodayInLimaYmd();
    if (reportMonthFromInput) {
        if (!reportMonthFromInput.value) {
            reportMonthFromInput.value = defaultDate;
        }
        reportMonthFromInput.onchange = () => renderReports();
    }
    if (reportMonthToInput) {
        if (!reportMonthToInput.value) {
            reportMonthToInput.value = defaultDate;
        }
        reportMonthToInput.onchange = () => renderReports();
    }

    const reportClientSelect = document.getElementById('reportClient');
    if (reportClientSelect) {
        reportClientSelect.onchange = () => renderReports();
    }

    document.querySelectorAll('.report-range-btn').forEach((button) => {
        button.onclick = () => setReportRange(button.dataset.reportRange);
    });

    const btnReportBoletaPrint = document.getElementById('btnReportBoletaPrint');
    if (btnReportBoletaPrint) {
        btnReportBoletaPrint.onclick = async () => {
            if (!reportSelectedPaymentId) {
                notificar('Boleta', 'Seleccione una boleta desde Reportes.', 'info');
                return;
            }
            await printSelectedBoleta(reportSelectedPaymentId);
        };
    }

    const btnReportBoletaWa = document.getElementById('btnReportBoletaWa');
    if (btnReportBoletaWa) {
        btnReportBoletaWa.onclick = async () => {
            if (!reportSelectedPaymentId) {
                notificar('Boleta', 'Seleccione una boleta desde Reportes.', 'info');
                return;
            }
            await sendSelectedBoletaWa(reportSelectedPaymentId);
        };
    }

    // Clientes: Pestañas de filtro
    const clientTabs = document.getElementById('clientTabs');
    if (clientTabs) {
        clientTabs.querySelectorAll('.tab-btn').forEach(btn => {
            btn.onclick = () => {
                clientTabs.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                resetPagination('clients');
                renderClients('tbClFull');
            };
        });
    }

    // Clientes: Filtro de plan
    const filterPlan = document.getElementById('filterPlan');
    if (filterPlan) {
        filterPlan.onchange = () => {
            resetPagination('clients');
            renderClients('tbClFull');
        };
    }

    const btnNotifPageRefresh = document.getElementById('btnNotifPageRefresh');
    if (btnNotifPageRefresh) {
        btnNotifPageRefresh.onclick = async () => {
            await renderNotifications();
        };
    }

    // Cargar datos iniciales solo después de iniciar sesión
    if (hasActiveSession()) {
        initAll();
    }

        const clientTabButtons = document.querySelectorAll('.client-tab-btn');
        clientTabButtons.forEach(button => {
            button.onclick = () => setClientModalTab(button.dataset.clientTab);
        });
}

async function loadPlansToSelect() {
    const sel = document.getElementById('selPlan');
    if (!sel) return;
    if (!hasActiveSession()) {
        sel.innerHTML = '<option value="">Inicie sesión para ver planes</option>';
        return;
    }
    try {
        const plans = await Api.get('/plans'); // Usar Api.get para consistencia
        if (!plans || plans.length === 0) {
            sel.innerHTML = '<option value="">No hay planes creados</option>';
            return;
        }
        sel.innerHTML = plans.map(p => `<option value="${p.id}" data-price="${p.price}">${p.name} - S/ ${p.price}</option>`).join('');
        syncClientPlanPrice();
    } catch (e) { 
        console.error('Error cargando planes en select:', e);
        sel.innerHTML = '<option value="">Error al cargar planes</option>';
    }
}

// Acciones globales
window.sendWhatsApp = async (id) => {
    try {
        const client = await ClientService.getById(id);
        if (!client || !client.phone) {
            notificar('Error', 'El cliente no tiene número de celular.', 'error');
            return;
        }

        if (String(client.status || '').toLowerCase() === 'suspendido') {
            notificar('Cliente suspendido', 'Este cliente no puede recibir recordatorios mientras esté suspendido.', 'info');
            return;
        }

        const dueYmd = toYmdString(parseDateValue(client.due_date)) || '';
        const cycleStartYmd = addMonthsToYmdFront(dueYmd, -1);
        const cutoffYmd = addDaysToYmd(dueYmd, 4);

        const templates = await getMessageTemplates();
        const message = applyMessageTemplate(templates.reminder_message, {
            client_name: client.name || 'Cliente',
            plan_name: client.plan_name || '',
            address: client.address || 'direccion no registrada',
            monthly_amount: Number(client.monthly_amount || 0).toFixed(2),
            cycle_start: formatYmdLongEs(cycleStartYmd),
            cycle_end: formatYmdLongEs(dueYmd),
            due_date: formatYmdLongEs(dueYmd),
            cutoff_date: formatYmdLongEs(cutoffYmd),
            days_left: ''
        });
        await Api.post('/whatsapp/send', { phone: client.phone, message });
        notificar('WhatsApp enviado', 'El recordatorio ha sido enviado correctamente.', 'success');
    } catch (e) { 
        notificar('Error', e.message || 'No se pudo enviar el mensaje.', 'error');
    }
};

window.viewReceipt = async (paymentId) => {
    try {
        const payments = await PaymentService.getAllForStats();
        const payment = payments.find(p => p.id == paymentId);
        if (!payment) {
            notificar('Error', 'Pago no encontrado', 'error');
            return;
        }

        const client = await ClientService.getById(payment.client_id);
        if (!client) {
            notificar('Error', 'Cliente no encontrado', 'error');
            return;
        }

        const receiptNumber = payment.receipt_number || `B-${String(payment.id).padStart(4, '0')}`;

        const res = await fetch(`${API_URL}/payments/${payment.id}/receipt-pdf`, {
            headers: { Authorization: `Bearer ${sessionStorage.getItem('token')}` }
        });
        if (!res.ok) throw new Error('Error al generar PDF');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `boleta_${receiptNumber}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        notificar('PDF Generado', 'El recibo se descargó exitosamente', 'success');
    } catch (err) {
        console.error(err);
        notificar('Error', 'No se pudo generar el PDF: ' + err.message, 'error');
    }
};

window.editClient = async (id) => {
    try {
        const client = await ClientService.getById(id);
        if (!client) return;

        // Cambiar título del modal
        const modalTitle = document.getElementById('clientModalTitle');
        if (modalTitle) modalTitle.textContent = 'Editar Cliente';

        const fCl = document.getElementById('fCl');
        if (fCl) {
            // Llenar campos Datos del Cliente
            fCl.name.value = client.name || '';
            fCl.dni.value = client.dni || '';
            fCl.address.value = client.address || '';
            fCl.phone.value = client.phone || '';
            fCl.monthly_amount.value = client.monthly_amount || '';
            fCl.payment_day.value = client.payment_day || '1';
            const clientStatus = document.getElementById('selClientStatus');
            if (clientStatus) {
                clientStatus.value = String(client.status || '').toLowerCase() === 'suspendido' ? 'suspendido' : 'activo';
            }
            
            // Llenar campos Datos Técnicos
            if (client.installation_date) {
                fCl.installation_date.value = client.installation_date.split('T')[0];
            } else {
                fCl.installation_date.value = '';
            }
            fCl.installation_type.value = client.installation_type || 'FTTH';
            fCl.network_user.value = client.network_user || '';
            fCl.network_pass.value = client.network_pass || '';
            fCl.wifi_name.value = client.wifi_name || '';
            if (fCl.network_pass) fCl.network_pass.type = 'password';
            const btnToggleNetworkPass = document.getElementById('btnToggleNetworkPass');
            if (btnToggleNetworkPass) {
                btnToggleNetworkPass.innerHTML = '<i data-lucide="eye" size="16"></i>';
                lucide.createIcons();
            }

            // Cargar planes y seleccionar el correcto
            await loadPlansToSelect();
            fCl.plan_id.value = client.plan_id || '';
            syncClientPlanPrice();

            // Guardar el ID para saber que es edición
            const idInput = document.getElementById('clientId');
            if (idInput) idInput.value = client.id;
        }

            setClientModalTab('basicos');
        openMo('moCl');
    } catch (e) {
        console.error(e);
        notificar('Error', 'No se pudo cargar el cliente', 'error');
    }
};

const clientPlanSelect = document.getElementById('selPlan');
if (clientPlanSelect) {
    clientPlanSelect.onchange = syncClientPlanPrice;
}

window.deleteClient = async (id) => {
    const si = await confirmar('Eliminar Cliente', '¿Estás seguro de eliminar este cliente? Se perderán todos sus datos y registros de pago.');
    if (!si) return;
    try {
        await ClientService.delete(id);
        renderClients('tbClFull');
        if (typeof renderStats === 'function') renderStats();
        notificar('Eliminado', 'El cliente ha sido eliminado correctamente.', 'success');
    } catch (e) { 
        notificar('Error', 'No se pudo eliminar el cliente.', 'error');
    }
};

window.deletePayment = async (id) => {
    const si = await confirmar('Eliminar Pago', '¿Estás seguro de eliminar este comprobante de pago? Esta acción no se puede deshacer.');
    if (!si) return;
    try {
        await Api.delete(`/payments/${id}`);
        renderPaymentsPage();
        if (typeof renderStats === 'function') renderStats();
        if (typeof renderReports === 'function') renderReports();
        notificar('Eliminado', 'El pago ha sido eliminado correctamente.', 'success');
    } catch (e) { 
        notificar('Error', 'No se pudo eliminar el pago.', 'error');
    }
};

window.toggleClientSuspension = async (id) => {
    try {
        const client = await ClientService.getById(id);
        if (!client) return;

        const currentStatus = String(client.status || 'activo').toLowerCase();

        if (currentStatus === 'suspendido') {
            const confirmed = await confirmar('Reactivar cliente', `Se reactivará a ${client.name} y volverá a recibir recordatorios. ¿Continuar?`);
            if (!confirmed) return;

            await ClientService.update(id, {
                ...client,
                status: 'activo'
            });

            notificar('Cliente reactivado', 'El servicio volvió a estar activo.', 'success');
        } else {
            const confirmed = await confirmar('Suspender cliente', `Se suspenderá a ${client.name}. Mientras esté suspendido no recibirá recordatorios. ¿Continuar?`);
            if (!confirmed) return;

            await ClientService.update(id, {
                ...client,
                status: 'suspendido'
            });

            notificar('Cliente suspendido', 'El servicio quedó suspendido y no recibirá recordatorios.', 'success');
        }

        if (typeof renderClients === 'function') renderClients('tbClFull');
        if (typeof renderStats === 'function') renderStats();
        if (typeof renderUpcomingDueDates === 'function') renderUpcomingDueDates();
        if (typeof renderCalendar === 'function') renderCalendar();
    } catch (error) {
        console.error(error);
        notificar('Error', error.message || 'No se pudo cambiar la suspensión.', 'error');
    }
};

window.editPlan = async (id) => {
    try {
        const plan = await Api.get(`/plans/${id}`);
        if (!plan) return;

        document.getElementById('planModalTitle').textContent = 'Editar Plan';
        document.getElementById('planId').value = plan.id;
        document.getElementById('planName').value = plan.name;
        document.getElementById('planPrice').value = plan.price;
        setCurrentPlanColor(plan.color);
        
        // Actualizar vista previa y selección de color
        const dot = document.getElementById('planColorDot');
        const bar = document.getElementById('planColorBar');
        if (dot) dot.style.background = currentPlanColor;
        if (bar) bar.style.background = currentPlanColor;
        
        let isPreset = false;
        document.querySelectorAll('.color-swatch:not(.custom-picker-btn)').forEach(s => {
            const match = s.dataset.color === currentPlanColor;
            s.classList.toggle('active', match);
            if (match) isPreset = true;
        });

        const customBtn = document.getElementById('btnCustomColor');
        if (customBtn) customBtn.classList.toggle('active', !isPreset);

        document.getElementById('planFeatures').value = plan.features || '';

        openMo('moPlan');
    } catch (e) { 
        console.error('Error al cargar datos del plan:', e);
        notificar('Error', e.message || 'Error al cargar datos del plan', 'error');
    }
};

window.deletePlan = async (id) => {
    const si = await confirmar('Eliminar Plan', '¿Estás seguro de eliminar este plan? Esta acción no se puede deshacer.');
    if (!si) return;
    try {
        await Api.delete(`/plans/${id}`);
        if (typeof renderPlans === 'function') renderPlans();
        notificar('Eliminado', 'El plan ha sido eliminado correctamente.', 'success');
    } catch (e) { 
        notificar('Error', 'No se pudo eliminar el plan.', 'error');
    }
};

window.openNewPlanModal = () => {
    document.getElementById('planModalTitle').textContent = 'Nuevo Plan';
    document.getElementById('planId').value = '';
    
    // Resetear color y vista previa
    const defaultColor = '#00d68f';
    const dot = document.getElementById('planColorDot');
    const bar = document.getElementById('planColorBar');
    const planColor = document.getElementById('planColor');
    setCurrentPlanColor(defaultColor);
    if (planColor) planColor.value = defaultColor;
    
    document.querySelectorAll('.color-swatch:not(.custom-picker-btn)').forEach(s => {
        s.classList.toggle('active', s.dataset.color === defaultColor);
    });

    const customBtn = document.getElementById('btnCustomColor');
    if (customBtn) customBtn.classList.remove('active');

    const fPlan = document.getElementById('fPlan');
    if (fPlan) fPlan.reset();
    openMo('moPlan');
};

window.exportCSV = () => {
    if (!currentReportRows.length) {
        notificar('Exportación', 'No hay datos para exportar.', 'info');
        return;
    }

    const monthFromInput = document.getElementById('reportMonthFrom');
    const monthToInput = document.getElementById('reportMonthTo');
    const defaultDate = getTodayInLimaYmd();
    const selectedFrom = monthFromInput?.value || defaultDate;
    const selectedTo = monthToInput?.value || selectedFrom;

    const headers = ['Boleta', 'Fecha Pago', 'Cliente', 'Monto', 'Metodo', 'Observaciones'];
    const rows = currentReportRows.map((p) => [
        p.receipt_number || `B-${String(p.id).padStart(4, '0')}`,
        formatearFechaConHora(p.payment_date),
        p.client_name || '',
        Number(p.amount || 0).toFixed(2),
        p.method || '',
        p.observations || ''
    ]);

    const csvContent = [headers, ...rows]
        .map((row) => row.map((cell) => `"${String(cell || '').replace(/"/g, '""')}"`).join(','))
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateTag = getTodayInLimaYmd();

    link.href = url;
    link.download = `reporte_pagos_${selectedFrom}_a_${selectedTo}_${dateTag}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    notificar('Exportación', 'CSV generado correctamente.', 'success');
};

// Sistema de Notificaciones Globales
window.notificar = (titulo, mensaje, tipo = 'success') => {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const icons = {
        success: 'check-circle',
        error: 'alert-circle',
        info: 'info'
    };

    const toast = document.createElement('div');
    toast.className = `toast ${tipo}`;
    toast.innerHTML = `
        <div class="toast-ic"><i data-lucide="${icons[tipo] || 'bell'}" size="20"></i></div>
        <div class="toast-c">
            <div class="toast-t">${titulo}</div>
            <div class="toast-m">${mensaje}</div>
        </div>
    `;

    container.appendChild(toast);
    lucide.createIcons();

    // Eliminar del DOM después de la animación
    setTimeout(() => {
        toast.remove();
    }, 4000);
};

// Sistema de Confirmación Global
window.confirmar = (titulo, mensaje) => {
    return new Promise((resolve) => {
        const modal = document.getElementById('moConfirm');
        const btnOk = document.getElementById('btnConfirmOk');
        const btnCancel = document.getElementById('btnConfirmCancel');
        const titleEl = document.getElementById('confirmTitle');
        const msgEl = document.getElementById('confirmMsg');

        if (!modal || !btnOk || !btnCancel) return resolve(false);

        titleEl.textContent = titulo;
        msgEl.textContent = mensaje;
        modal.classList.add('open');

        const close = (res) => {
            modal.classList.remove('open');
            btnOk.onclick = null;
            btnCancel.onclick = null;
            resolve(res);
        };

        btnOk.onclick = () => close(true);
        btnCancel.onclick = () => close(false);
    });
};

// Helpers de UI
function formatearFechaCorta(isoStr) {
    if (!isoStr) return '—';
    const date = parseDateValue(isoStr);
    if (!date || Number.isNaN(date.getTime())) return isoStr;

    const dia = date.getDate().toString().padStart(2, '0');
    const mes = (date.getMonth() + 1).toString().padStart(2, '0');
    const anio = date.getFullYear().toString().slice(-2);

    return `${dia}/${mes}/${anio}`;
}

function formatearFecha(isoStr) {
    if (!isoStr) return '—';
    const date = parseDateValue(isoStr);
    if (!date || Number.isNaN(date.getTime())) return isoStr;

    const dia = date.getDate().toString().padStart(2, '0');
    const mes = (date.getMonth() + 1).toString().padStart(2, '0');
    const anio = date.getFullYear();
    const hora = date.getHours().toString().padStart(2, '0');
    const min = date.getMinutes().toString().padStart(2, '0');

    return `${dia}/${mes}/${anio} ${hora}:${min}`;
}

function formatearFechaSoloDia(isoStr) {
    if (!isoStr) return '—';
    const date = parseDateValue(isoStr);
    if (!date || Number.isNaN(date.getTime())) return isoStr;

    const dia = date.getDate().toString().padStart(2, '0');
    const mes = (date.getMonth() + 1).toString().padStart(2, '0');
    const anio = date.getFullYear();

    return `${dia}/${mes}/${anio}`;
}

function formatearFechaConHora(isoStr) {
    if (!isoStr) return '—';
    const date = parseDateValue(isoStr);
    if (!date || Number.isNaN(date.getTime())) return isoStr;

    const dia = date.getDate().toString().padStart(2, '0');
    const mes = (date.getMonth() + 1).toString().padStart(2, '0');
    const anio = date.getFullYear();
    const horas = date.getHours().toString().padStart(2, '0');
    const minutos = date.getMinutes().toString().padStart(2, '0');

    return `${dia}/${mes}/${anio} ${horas}:${minutos}`;
}


function parseDateValue(value) {
    if (!value) return null;
    if (value instanceof Date) return new Date(value.getTime());

    const raw = String(value).trim();
    const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnlyMatch) {
        // For pure dates, use midday to avoid day-shift by timezone conversions.
        return new Date(
            Number(dateOnlyMatch[1]),
            Number(dateOnlyMatch[2]) - 1,
            Number(dateOnlyMatch[3]),
            12,
            0,
            0,
            0
        );
    }

    // Parse local datetime only when the string has no explicit timezone.
    const datetimeMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (datetimeMatch) {
        return new Date(
            Number(datetimeMatch[1]),
            Number(datetimeMatch[2]) - 1,
            Number(datetimeMatch[3]),
            Number(datetimeMatch[4]),
            Number(datetimeMatch[5]),
            Number(datetimeMatch[6] || 0),
            0
        );
    }

    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed;
}

function normalizeToMidday(dateValue) {
    const date = parseDateValue(dateValue);
    if (!date) return null;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
}

function getDiffInDays(dateA, dateB) {
    const left = normalizeToMidday(dateA);
    const right = normalizeToMidday(dateB);
    if (!left || !right) return 0;

    return Math.round((left - right) / (1000 * 60 * 60 * 24));
}

function getTodayInLimaYmd() {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });

    const parts = formatter.formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;

    if (!year || !month || !day) {
        const fallback = new Date();
        const yy = fallback.getFullYear();
        const mm = String(fallback.getMonth() + 1).padStart(2, '0');
        const dd = String(fallback.getDate()).padStart(2, '0');
        return `${yy}-${mm}-${dd}`;
    }

    return `${year}-${month}-${day}`;
}

function getCurrentTimeInLimaHm() {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Lima',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });

    const parts = formatter.formatToParts(now);
    const hour = parts.find((p) => p.type === 'hour')?.value;
    const minute = parts.find((p) => p.type === 'minute')?.value;

    if (!hour || !minute) {
        const fallback = new Date();
        const hh = String(fallback.getHours()).padStart(2, '0');
        const mm = String(fallback.getMinutes()).padStart(2, '0');
        return `${hh}:${mm}`;
    }

    return `${hour}:${minute}`;
}

function getTodayInDeviceYmd() {
    const now = new Date();
    const yy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
}

function getCurrentTimeInDeviceHm() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}

function openMo(id) { document.getElementById(id).classList.add('open'); }
function closeMo(id) { document.getElementById(id).classList.remove('open'); }

// ============================================
// UTILIDAD DE PAGINACIÓN REUTILIZABLE
// ============================================
let currentPaginationState = {
    clients: { page: 1, limit: 15 },
    payments: { page: 1, limit: 10 },
    reports: { page: 1, limit: 10 }
};

/**
 * Renderiza controles de paginación en un contenedor
 * @param {string} containerId - ID del elemento contenedor
 * @param {Object} options
 *   - currentPage: número de página actual (1-based)
 *   - totalPages: total de páginas
 *   - totalItems: total de items
 *   - limit: items por página
 *   - onPageChange: callback(page, limit) cuando cambia la página
 *   - key: clave única para el estado (ej: 'clients', 'payments', 'reports')
 *   - showPerPageSelector: mostrar selector de items por página
 */
function renderPagination(containerId, options) {
    const {
        currentPage,
        totalPages,
        totalItems,
        limit,
        onPageChange,
        key = 'default',
        showPerPageSelector = true
    } = options;

    const container = document.getElementById(containerId);
    if (!container) return;

    if (!currentPaginationState[key]) {
        currentPaginationState[key] = { page: 1, limit: limit || 15 };
    }
    currentPaginationState[key].page = currentPage;
    currentPaginationState[key].limit = limit;

    const startItem = totalItems === 0 ? 0 : (currentPage - 1) * limit + 1;
    const endItem = Math.min(currentPage * limit, totalItems);

    let html = `
        <div class="pagination" style="display: flex; align-items: center; justify-content: center; gap: 0.5rem; margin-top: 1.25rem; flex-wrap: wrap; padding: 0.5rem;">
            <div class="pagination-info" style="color: var(--text2); font-size: 0.8rem; font-weight: 500;">
                Mostrando ${startItem}-${endItem} de ${totalItems}
            </div>
    `;

    const btnStyle = "padding: 0.5rem 0.85rem; border: 1px solid var(--border); background: var(--card); color: var(--text); border-radius: 10px; cursor: pointer; font-size: 0.85rem; font-weight: 500; transition: all 0.15s ease; min-width: 40px;";
    const btnDisabledStyle = `${btnStyle} opacity: 0.4; cursor: not-allowed;`;
    const btnActiveStyle = `${btnStyle} border-color: var(--blue); background: var(--blue); color: white;`;

    // First page
    if (currentPage > 1) {
        html += `<button class="pagination-btn" data-page="1" title="Primera página" style="${btnStyle}">&laquo;&laquo;</button>`;
        html += `<button class="pagination-btn" data-page="${currentPage - 1}" title="Página anterior" style="${btnStyle}"><i data-lucide="chevron-left" size="14"></i></button>`;
    } else {
        html += `<button class="pagination-btn" disabled style="${btnDisabledStyle}">&laquo;&laquo;</button>`;
        html += `<button class="pagination-btn" disabled style="${btnDisabledStyle}"><i data-lucide="chevron-left" size="14"></i></button>`;
    }

    // Page numbers
    let startPage = Math.max(1, currentPage - 2);
    let endPage = Math.min(totalPages, startPage + 4);
    if (endPage - startPage < 4) {
        startPage = Math.max(1, endPage - 4);
    }

    if (startPage > 1) {
        html += `<span style="color: var(--text2); font-size: 0.8rem; padding: 0 0.5rem;">...</span>`;
    }

for (let i = startPage; i <= endPage; i++) {
        if (i === currentPage) {
            html += `<button class="pagination-btn active" data-page="${i}" style="${btnActiveStyle}">${i}</button>`;
        } else {
            html += `<button class="pagination-btn" data-page="${i}" style="${btnStyle}">${i}</button>`;
        }
    }

    if (endPage < totalPages) {
        html += `<span style="color: var(--text2); font-size: 0.8rem; padding: 0 0.5rem;">...</span>`;
    }

    // Next/Last page
    if (currentPage < totalPages) {
        html += `<button class="pagination-btn" data-page="${currentPage + 1}" title="Página siguiente" style="${btnStyle}"><i data-lucide="chevron-right" size="14"></i></button>`;
        html += `<button class="pagination-btn" data-page="${totalPages}" title="Última página" style="${btnStyle}">&raquo;&raquo;</button>`;
    } else {
        html += `<button class="pagination-btn" disabled style="${btnDisabledStyle}"><i data-lucide="chevron-right" size="14"></i></button>`;
        html += `<button class="pagination-btn" disabled style="${btnDisabledStyle}">&raquo;&raquo;</button>`;
    }

    // Per page selector
    if (showPerPageSelector) {
        // Different options based on key
        let pageOptions = '';
        if (key === 'clients') {
            pageOptions = `
                <option value="10" ${limit === 10 ? 'selected' : ''}>10</option>
                <option value="15" ${limit === 15 ? 'selected' : ''}>15</option>
                <option value="20" ${limit === 20 ? 'selected' : ''}>20</option>
                <option value="30" ${limit === 30 ? 'selected' : ''}>30</option>
            `;
        } else if (key === 'payments') {
            pageOptions = `
                <option value="5" ${limit === 5 ? 'selected' : ''}>5</option>
                <option value="10" ${limit === 10 ? 'selected' : ''}>10</option>
                <option value="15" ${limit === 15 ? 'selected' : ''}>15</option>
                <option value="20" ${limit === 20 ? 'selected' : ''}>20</option>
            `;
        } else {
            pageOptions = `
                <option value="5" ${limit === 5 ? 'selected' : ''}>5</option>
                <option value="10" ${limit === 10 ? 'selected' : ''}>10</option>
                <option value="15" ${limit === 15 ? 'selected' : ''}>15</option>
                <option value="20" ${limit === 20 ? 'selected' : ''}>20</option>
            `;
        }
        
        html += `
            <div style="margin-left: 1rem; display: flex; align-items: center; gap: 0.4rem;">
                <span style="font-size: 0.75rem; color: var(--text2); font-weight: 500;">Por página:</span>
                <select id="paginationPerPage_${key}" class="fi" style="padding: 0.4rem 2rem 0.4rem 0.8rem; font-size: 0.8rem; border-radius: 8px; border: 1px solid var(--border); background: var(--card); color: var(--text); cursor: pointer; appearance: none; background-image: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E\"); background-repeat: no-repeat; background-position: right 0.5rem center;">
                    ${pageOptions}
                </select>
            </div>
        `;
    }

    html += `</div>`;
    container.innerHTML = html;

    // Re-render lucide icons for pagination
    if (typeof lucide !== 'undefined') {
        lucide.createIcons({ nodes: container.querySelectorAll('[data-lucide]') });
    }

    container.querySelectorAll('.pagination-btn[data-page]').forEach(btn => {
        btn.onclick = () => {
            const page = parseInt(btn.dataset.page);
            if (page && page !== currentPage && onPageChange) {
                onPageChange(page);
            }
        };
    });

    if (showPerPageSelector) {
        const perPageSelect = container.querySelector(`#paginationPerPage_${key}`);
        if (perPageSelect) {
            perPageSelect.onchange = () => {
                const newLimit = parseInt(perPageSelect.value);
                currentPaginationState[key].limit = newLimit;
                if (onPageChange) {
                    onPageChange(1, newLimit);
                }
            };
        }
    }
}

// Perfil de usuario
async function renderProfile() {
    try {
        const res = await UserService.getProfile();
        if (!res.success) throw new Error(res.message);
        
        const user = res.user;
        
        // Header info
        document.getElementById('profileAvatar').textContent = user.username.charAt(0).toUpperCase();
        document.getElementById('profileUsername').textContent = user.username;
        document.getElementById('profileRole').textContent = user.role || 'Administrador';
        document.getElementById('profileSince').textContent = `Desde: ${formatearFechaSoloDia(user.created_at)}`;
        document.getElementById('currentUsername').value = user.username;

        // Setup password toggles
        setupProfilePasswordToggles();

        // Form: Cambiar Usuario
        const fUser = document.getElementById('fPerfilUser');
        if (fUser) {
            fUser.onsubmit = async (e) => {
                e.preventDefault();
                const newUser = document.getElementById('newUsername').value.trim();
                if (!newUser) return notificar('Error', 'Ingresa un usuario', 'error');
                if (newUser.length < 3) return notificar('Error', 'Mínimo 3 caracteres', 'error');
                if (newUser === user.username) return notificar('Info', 'Es el mismo usuario', 'info');
                
                try {
                    const res = await UserService.updateUsername(newUser);
                    if (res.success) {
                        notificar('Éxito', 'Usuario actualizado', 'success');
                        document.getElementById('currentUsername').value = newUser;
                        document.getElementById('newUsername').value = '';
                        updateSidebarUser(newUser);
                    } else {
                        notificar('Error', res.message, 'error');
                    }
                } catch (err) { notificar('Error', err.message, 'error'); }
            };
        }

        // Form: Cambiar Contraseña
        const fPass = document.getElementById('fPerfilPass');
        if (fPass) {
            fPass.onsubmit = async (e) => {
                e.preventDefault();
                const newP = document.getElementById('newPassword').value;
                const conf = document.getElementById('confirmPassword').value;
                
                if (!newP || !conf) return notificar('Error', 'Completa todos los campos', 'error');
                if (newP.length < 6) return notificar('Error', 'Mínimo 6 caracteres', 'error');
                if (newP !== conf) return notificar('Error', 'No coinciden', 'error');
                
                try {
                    const res = await UserService.changePassword(newP);
                    if (res.success) {
                        notificar('Éxito', 'Contraseña actualizada', 'success');
                        fPass.reset();
                    } else {
                        notificar('Error', res.message, 'error');
                    }
                } catch (err) { notificar('Error', err.message, 'error'); }
            };
        }

    } catch (err) {
        notificar('Error', 'No se pudo cargar perfil', 'error');
    }
}

function setupProfilePasswordToggles() {
    const toggles = [
        { btn: 'toggleNewPass', input: 'newPassword' },
        { btn: 'toggleConfirmPass', input: 'confirmPassword' }
    ];
    toggles.forEach(({ btn, input }) => {
        const b = document.getElementById(btn);
        const i = document.getElementById(input);
        if (b && i) {
            b.onclick = () => {
                const show = i.type === 'password';
                i.type = show ? 'text' : 'password';
                b.innerHTML = show ? '<i data-lucide="eye-off" size="16"></i>' : '<i data-lucide="eye" size="16"></i>';
                lucide.createIcons({ nodes: [b] });
            };
        }
    });
}

function updateSidebarUser(username) {
    const nameEl = document.querySelector('.sf-n');
    if (nameEl) nameEl.textContent = username;
    const av = document.querySelector('.sf-av');
    if (av) av.textContent = username.charAt(0).toUpperCase();
    const u = JSON.parse(sessionStorage.getItem('user') || '{}');
    u.username = username;
    sessionStorage.setItem('user', JSON.stringify(u));
}

function getPaginationState(key) {
    return currentPaginationState[key] || { page: 1, limit: 15 };
}

function resetPagination(key) {
    if (currentPaginationState[key]) {
        currentPaginationState[key].page = 1;
    }
}
