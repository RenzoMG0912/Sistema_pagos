const LIMA_OFFSET = '-05:00';
const LIMA_TIMEZONE = 'America/Lima';

const limaFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: LIMA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

function pad(value) {
    return String(value).padStart(2, '0');
}

function toYmdFromDate(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getLimaDateString(baseDate = new Date()) {
    const parts = limaFormatter.formatToParts(baseDate);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;

    if (!year || !month || !day) {
        return toYmdFromDate(baseDate);
    }

    return `${year}-${month}-${day}`;
}

function normalizeToYmd(value, fallbackToToday = false) {
    if (typeof value === 'string') {
        const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
            return `${match[1]}-${match[2]}-${match[3]}`;
        }
    }

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return toYmdFromDate(value);
    }

    if (fallbackToToday) {
        return getLimaDateString();
    }

    return null;
}

function parseYmd(ymd) {
    const match = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    return { year, month, day };
}

function getLastDayOfMonth(year, month) {
    return new Date(year, month, 0).getDate();
}

function addMonthsToYmd(ymd, monthsToAdd, targetDay) {
    const parsed = parseYmd(ymd);
    if (!parsed) return null;

    const baseMonthIndex = parsed.month - 1;
    const totalMonths = baseMonthIndex + Number(monthsToAdd || 0);

    const year = parsed.year + Math.floor(totalMonths / 12);
    const monthIndex = ((totalMonths % 12) + 12) % 12;
    const month = monthIndex + 1;

    const desiredDay = Number(targetDay || parsed.day);
    const maxDay = getLastDayOfMonth(year, month);
    const day = Math.min(desiredDay, maxDay);

    return `${year}-${pad(month)}-${pad(day)}`;
}

function calculateNextDueDateYmd(paymentDay, baseDate = new Date()) {
    const safePaymentDay = Number(paymentDay);
    const todayLima = getLimaDateString(baseDate);
    const today = parseYmd(todayLima);

    if (!today || !safePaymentDay) {
        return todayLima;
    }

    const maxCurrentMonth = getLastDayOfMonth(today.year, today.month);
    const currentMonthDay = Math.min(safePaymentDay, maxCurrentMonth);
    const candidateCurrent = `${today.year}-${pad(today.month)}-${pad(currentMonthDay)}`;

    // Si hoy es el mismo día o ya pasó, el próximo vencimiento va al siguiente mes.
    if (candidateCurrent <= todayLima) {
        return addMonthsToYmd(candidateCurrent, 1, safePaymentDay);
    }

    return candidateCurrent;
}

function toCompactYmd(baseDate = new Date()) {
    return getLimaDateString(baseDate).replace(/-/g, '');
}

// Calcular el ciclo de facturación basado en fecha de instalación
// Retorna objeto { startDate: 'YYYY-MM-DD', endDate: 'YYYY-MM-DD', installationDay, cycleKey: 'YYYY-MM' }
function calculateBillingCycle(paymentDateYmd, installationDateYmd) {
    if (!paymentDateYmd || !installationDateYmd) return null;

    const paymentParsed = parseYmd(paymentDateYmd);
    const installParsed = parseYmd(installationDateYmd);
    
    if (!paymentParsed || !installParsed) return null;

    const installDay = installParsed.day;
    const paymentYear = paymentParsed.year;
    const paymentMonth = paymentParsed.month;
    // El ciclo siempre corresponde al mes en que se registra el pago:
    // inicio = día de instalación en ese mes, fin = mismo día en el mes siguiente.
    let cycleStartMonth = paymentMonth;
    let cycleStartYear = paymentYear;

    // Inicio: installDay del mes del ciclo
    const maxDayStart = getLastDayOfMonth(cycleStartYear, cycleStartMonth);
    const actualStartDay = Math.min(installDay, maxDayStart);
    const cycleStart = `${cycleStartYear}-${pad(cycleStartMonth)}-${pad(actualStartDay)}`;

    // Fin: día anterior al installDay del siguiente mes
    let cycleEndMonth = cycleStartMonth + 1;
    let cycleEndYear = cycleStartYear;
    if (cycleEndMonth > 12) {
        cycleEndMonth = 1;
        cycleEndYear += 1;
    }

    const maxDayEnd = getLastDayOfMonth(cycleEndYear, cycleEndMonth);
    const actualEndDay = Math.min(installDay, maxDayEnd);
    const cycleEnd = `${cycleEndYear}-${pad(cycleEndMonth)}-${pad(actualEndDay)}`;

    // Key único para identificar el ciclo
    const cycleKey = `${cycleStartYear}-${pad(cycleStartMonth)}`;

    return {
        startDate: cycleStart,
        endDate: cycleEnd,
        installationDay: installDay,
        cycleKey: cycleKey,
        cycleMonth: cycleStartMonth,
        cycleYear: cycleStartYear
    };
}

// Comparar si dos pagos están en el mismo ciclo
function isSameBillingCycle(paymentDate1Ymd, paymentDate2Ymd, installationDateYmd) {
    const cycle1 = calculateBillingCycle(paymentDate1Ymd, installationDateYmd);
    const cycle2 = calculateBillingCycle(paymentDate2Ymd, installationDateYmd);
    
    if (!cycle1 || !cycle2) return false;
    
    return cycle1.cycleKey === cycle2.cycleKey;
}

module.exports = {
    LIMA_OFFSET,
    LIMA_TIMEZONE,
    getLimaDateString,
    normalizeToYmd,
    parseYmd,
    addMonthsToYmd,
    calculateNextDueDateYmd,
    toCompactYmd,
    calculateBillingCycle,
    isSameBillingCycle
};
