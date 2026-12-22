"use strict";
/**
 * Date range resolution, presets calculation, and validation utilities
 * Specifically built for Indian Financial Year (1 April - 31 March) and standard offline operations.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.toLocalISODate = toLocalISODate;
exports.formatISODateToDisplay = formatISODateToDisplay;
exports.parseDisplayDateToISO = parseDisplayDateToISO;
exports.getDateRangePreset = getDateRangePreset;
exports.validateDateRange = validateDateRange;
exports.formatReportingPeriod = formatReportingPeriod;
/**
 * Converts a Date object to local YYYY-MM-DD string without UTC timezone shift.
 */
function toLocalISODate(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
/**
 * Formats YYYY-MM-DD string into Indian display format DD-MM-YYYY safely.
 */
function formatISODateToDisplay(isoStr) {
    if (!isoStr)
        return '-';
    const clean = isoStr.split('T')[0].trim();
    const parts = clean.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
        return `${parts[2].padStart(2, '0')}-${parts[1].padStart(2, '0')}-${parts[0]}`;
    }
    return isoStr;
}
/**
 * Parses DD-MM-YYYY string back to YYYY-MM-DD ISO string.
 */
function parseDisplayDateToISO(displayStr) {
    if (!displayStr)
        return '';
    const clean = displayStr.trim();
    const parts = clean.split('-');
    if (parts.length === 3 && parts[2].length === 4) {
        return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
    return clean;
}
/**
 * Calculates start and end dates (YYYY-MM-DD) for a given preset relative to a base date.
 * Fully offline, handles Indian Financial Year (1 April to 31 March).
 */
function getDateRangePreset(preset, baseDate) {
    const now = baseDate ? new Date(baseDate) : new Date();
    switch (preset) {
        case 'TODAY': {
            const today = toLocalISODate(now);
            return { fromDate: today, toDate: today };
        }
        case 'YESTERDAY': {
            const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
            const yestStr = toLocalISODate(yest);
            return { fromDate: yestStr, toDate: yestStr };
        }
        case 'LAST_7_DAYS': {
            const toDate = toLocalISODate(now);
            const fromObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
            return { fromDate: toLocalISODate(fromObj), toDate };
        }
        case 'LAST_30_DAYS': {
            const toDate = toLocalISODate(now);
            const fromObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
            return { fromDate: toLocalISODate(fromObj), toDate };
        }
        case 'THIS_MONTH': {
            const fromDate = toLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1));
            const toDate = toLocalISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
            return { fromDate, toDate };
        }
        case 'PREVIOUS_MONTH': {
            const fromDate = toLocalISODate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
            const toDate = toLocalISODate(new Date(now.getFullYear(), now.getMonth(), 0));
            return { fromDate, toDate };
        }
        case 'THIS_QUARTER': {
            const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
            const fromDate = toLocalISODate(new Date(now.getFullYear(), quarterStartMonth, 1));
            const toDate = toLocalISODate(new Date(now.getFullYear(), quarterStartMonth + 3, 0));
            return { fromDate, toDate };
        }
        case 'PREVIOUS_QUARTER': {
            const currentQuarterStart = Math.floor(now.getMonth() / 3) * 3;
            const fromDate = toLocalISODate(new Date(now.getFullYear(), currentQuarterStart - 3, 1));
            const toDate = toLocalISODate(new Date(now.getFullYear(), currentQuarterStart, 0));
            return { fromDate, toDate };
        }
        case 'THIS_FINANCIAL_YEAR': {
            // Indian Financial Year: 1 April to 31 March
            const currentYear = now.getFullYear();
            const fyStartYear = now.getMonth() >= 3 ? currentYear : currentYear - 1;
            return {
                fromDate: `${fyStartYear}-04-01`,
                toDate: `${fyStartYear + 1}-03-31`,
            };
        }
        case 'PREVIOUS_FINANCIAL_YEAR': {
            const currentYear = now.getFullYear();
            const fyStartYear = (now.getMonth() >= 3 ? currentYear : currentYear - 1) - 1;
            return {
                fromDate: `${fyStartYear}-04-01`,
                toDate: `${fyStartYear + 1}-03-31`,
            };
        }
        case 'ALL_TIME':
        case 'CUSTOM':
        default:
            return { fromDate: '', toDate: '' };
    }
}
/**
 * Validates a date range.
 * Returns isValid: false with error message if From Date is after To Date.
 */
function validateDateRange(fromDate, toDate) {
    if (fromDate && toDate && fromDate > toDate) {
        return {
            isValid: false,
            error: 'From Date cannot be later than To Date.',
        };
    }
    return { isValid: true };
}
/**
 * Formats reporting period text for reports, preview and downloads.
 * Example: '01-09-2026 to 30-09-2026' or 'All Time (Complete History)'.
 */
function formatReportingPeriod(fromDate, toDate) {
    if (fromDate && toDate) {
        return `${formatISODateToDisplay(fromDate)} to ${formatISODateToDisplay(toDate)}`;
    }
    if (fromDate) {
        return `From ${formatISODateToDisplay(fromDate)} onwards`;
    }
    if (toDate) {
        return `Up to ${formatISODateToDisplay(toDate)}`;
    }
    return 'All Time (Complete History)';
}
