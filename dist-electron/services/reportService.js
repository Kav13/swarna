"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportService = void 0;
const connection_1 = require("../database/connection");
const interestService_1 = require("./interestService");
const settingService_1 = require("./settingService");
const dateRange_1 = require("../utils/dateRange");
class ReportService {
    /**
     * Fetches real-time dashboard metrics and summary statistics.
     * If a date filter is provided, respects the selected reporting period.
     * If omitted, returns current real-time stats (100% backward compatible).
     */
    static getDashboardStats(filter) {
        const db = (0, connection_1.getDb)();
        const today = (0, dateRange_1.toLocalISODate)(new Date());
        let normalizedFilter = { ...(filter || {}) };
        if (normalizedFilter.preset && normalizedFilter.preset !== 'CUSTOM' && (!normalizedFilter.fromDate || !normalizedFilter.toDate)) {
            const p = (0, dateRange_1.getDateRangePreset)(normalizedFilter.preset);
            normalizedFilter.fromDate = p.fromDate;
            normalizedFilter.toDate = p.toDate;
        }
        const fromDate = normalizedFilter.fromDate || '';
        const toDate = normalizedFilter.toDate || '';
        // If date filter is provided for loans
        let loanDateWhere = '';
        const loanDateParams = [];
        if (fromDate) {
            loanDateWhere += ' AND loan_date >= ?';
            loanDateParams.push(fromDate);
        }
        if (toDate) {
            loanDateWhere += ' AND loan_date <= ?';
            loanDateParams.push(toDate);
        }
        // Loan counts & financial totals
        const loansRow = db.prepare(`
      SELECT
        COUNT(CASE WHEN status IN ('ACTIVE', 'PARTIALLY_PAID') THEN 1 END) as active_loans_count,
        COUNT(CASE WHEN status = 'OVERDUE' THEN 1 END) as overdue_loans_count,
        COUNT(CASE WHEN status = 'CLOSED' THEN 1 END) as closed_loans_count,
        COALESCE(SUM(CASE WHEN status IN ('ACTIVE', 'PARTIALLY_PAID', 'OVERDUE') THEN principal_outstanding_paise ELSE 0 END), 0) as principal_outstanding,
        COALESCE(SUM(CASE WHEN status IN ('ACTIVE', 'PARTIALLY_PAID', 'OVERDUE') THEN other_charges_paise ELSE 0 END), 0) as other_charges_outstanding,
        COALESCE(SUM(principal_paise), 0) as total_disbursed,
        COUNT(CASE WHEN status IN ('ACTIVE', 'PARTIALLY_PAID') AND due_date = ? THEN 1 END) as due_today,
        COUNT(CASE WHEN status IN ('ACTIVE', 'PARTIALLY_PAID') AND due_date > ? AND due_date <= date(?, '+7 days') THEN 1 END) as due_7d,
        COUNT(CASE WHEN status IN ('ACTIVE', 'PARTIALLY_PAID') AND due_date > ? AND due_date <= date(?, '+30 days') THEN 1 END) as due_30d
      FROM loans
      WHERE 1=1 ${loanDateWhere}
    `).get(today, today, today, today, today, ...loanDateParams);
        // Calculate accrued unpaid interest & charges across active loans
        const asOfDate = toDate || today;
        const activeLoans = db.prepare(`
      SELECT * FROM loans
      WHERE status IN ('ACTIVE', 'PARTIALLY_PAID', 'OVERDUE')
      ${loanDateWhere}
    `).all(...loanDateParams);
        let dynamicAccruedInterestPaise = 0;
        for (const l of activeLoans) {
            const calc = interestService_1.InterestService.calculateAccruedInterest(l, asOfDate);
            dynamicAccruedInterestPaise += calc.interest_accrued_paise;
        }
        const principalOutstanding = loansRow?.principal_outstanding || 0;
        const otherChargesOutstanding = loansRow?.other_charges_outstanding || 0;
        const totalDues = principalOutstanding + dynamicAccruedInterestPaise + otherChargesOutstanding;
        // Repayments collected with payment_date filter
        let paymentDateWhere = '';
        const paymentDateParams = [];
        if (fromDate) {
            paymentDateWhere += ' AND payment_date >= ?';
            paymentDateParams.push(fromDate);
        }
        if (toDate) {
            paymentDateWhere += ' AND payment_date <= ?';
            paymentDateParams.push(toDate);
        }
        const repaymentsRow = db.prepare(`
      SELECT COALESCE(SUM(total_amount_paise), 0) as total_collected
      FROM payments
      WHERE 1=1 ${paymentDateWhere}
    `).get(...paymentDateParams);
        // Collateral weights currently pledged (or pledged in period)
        const collateralRow = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN i.material = 'GOLD' THEN i.net_weight_grams ELSE 0 END), 0) as gold_weight,
        COALESCE(SUM(CASE WHEN i.material = 'SILVER' THEN i.net_weight_grams ELSE 0 END), 0) as silver_weight
      FROM loan_items i
      JOIN loans l ON i.loan_id = l.id
      WHERE i.status = 'PLEDGED'
      ${loanDateWhere.replace(/loan_date/g, 'l.loan_date')}
    `).get(...loanDateParams);
        // Active customers
        const customersRow = db.prepare(`
      SELECT COUNT(DISTINCT customer_id) as active_customers
      FROM loans
      WHERE status IN ('ACTIVE', 'PARTIALLY_PAID', 'OVERDUE')
      ${loanDateWhere}
    `).get(...loanDateParams);
        // Recent activity audit logs
        let auditDateWhere = '';
        const auditParams = [];
        if (fromDate) {
            auditDateWhere += ' AND date(timestamp) >= ?';
            auditParams.push(fromDate);
        }
        if (toDate) {
            auditDateWhere += ' AND date(timestamp) <= ?';
            auditParams.push(toDate);
        }
        const recentActivity = db.prepare(`
      SELECT * FROM audit_logs
      WHERE 1=1 ${auditDateWhere}
      ORDER BY timestamp DESC LIMIT 10
    `).all(...auditParams);
        return {
            active_loans_count: (loansRow?.active_loans_count || 0) + (loansRow?.overdue_loans_count || 0),
            principal_outstanding_paise: principalOutstanding,
            interest_outstanding_paise: dynamicAccruedInterestPaise,
            other_charges_outstanding_paise: otherChargesOutstanding,
            total_dues_paise: totalDues,
            total_disbursed_paise: loansRow?.total_disbursed || 0,
            total_collected_paise: repaymentsRow?.total_collected || 0,
            closed_loans_count: loansRow?.closed_loans_count || 0,
            overdue_loans_count: loansRow?.overdue_loans_count || 0,
            loans_due_today: loansRow?.due_today || 0,
            loans_due_7days: loansRow?.due_7d || 0,
            loans_due_30days: loansRow?.due_30d || 0,
            total_gold_weight_grams: +(collateralRow?.gold_weight || 0).toFixed(3),
            total_silver_weight_grams: +(collateralRow?.silver_weight || 0).toFixed(3),
            active_customers_count: customersRow?.active_customers || 0,
            recent_activity: recentActivity,
        };
    }
    /**
     * Retrieves structured report data, summary metrics, and itemized records for any report type
     * with strict date-filtering and business date vs entry timestamp distinction.
     */
    static getReportData(reportType, filter, options) {
        const db = (0, connection_1.getDb)();
        const typeUpper = (reportType || 'LOANS').toUpperCase();
        // Normalize date filter
        const normalized = { ...(filter || {}) };
        if (normalized.preset && normalized.preset !== 'CUSTOM' && (!normalized.fromDate || !normalized.toDate)) {
            const p = (0, dateRange_1.getDateRangePreset)(normalized.preset);
            normalized.fromDate = p.fromDate;
            normalized.toDate = p.toDate;
        }
        const validation = (0, dateRange_1.validateDateRange)(normalized.fromDate, normalized.toDate);
        if (!validation.isValid) {
            throw new Error(validation.error || 'Invalid date range.');
        }
        const fromDate = normalized.fromDate || '';
        const toDate = normalized.toDate || '';
        const reportingPeriod = (0, dateRange_1.formatReportingPeriod)(fromDate, toDate);
        const today = (0, dateRange_1.toLocalISODate)(new Date());
        const asOfDate = toDate || today;
        const generatedAt = `${(0, dateRange_1.formatISODateToDisplay)(today)} ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
        const generatedBy = options?.generatedBy || 'Staff';
        // 1. LOANS / NEW_LOANS: Filtered by loan_date (Actual business date)
        if (typeUpper === 'LOANS' || typeUpper === 'NEW_LOANS') {
            const isNewOnly = typeUpper === 'NEW_LOANS';
            let where = 'WHERE 1=1';
            const params = [];
            if (fromDate) {
                where += ' AND l.loan_date >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND l.loan_date <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT l.*, c.full_name as customer_name, c.phone as customer_phone
        FROM loans l
        JOIN customers c ON l.customer_id = c.id
        ${where}
        ORDER BY l.loan_date DESC, l.created_at DESC
      `).all(...params);
            let totalDisbursedPaise = 0;
            let totalPrincipalOutstandingPaise = 0;
            let totalAccruedInterestPaise = 0;
            let totalValuationPaise = 0;
            let activeCount = 0;
            let closedCount = 0;
            const dataRows = [];
            for (const r of rows) {
                totalDisbursedPaise += r.principal_paise;
                totalValuationPaise += r.total_valuation_paise || 0;
                let accruedInterestPaise = 0;
                if (['ACTIVE', 'PARTIALLY_PAID', 'OVERDUE'].includes(r.status)) {
                    activeCount++;
                    const calc = interestService_1.InterestService.calculateAccruedInterest(r, asOfDate);
                    accruedInterestPaise = calc.interest_accrued_paise;
                    totalPrincipalOutstandingPaise += r.principal_outstanding_paise;
                    totalAccruedInterestPaise += accruedInterestPaise;
                }
                else if (r.status === 'CLOSED') {
                    closedCount++;
                }
                const principalOutInr = (r.principal_outstanding_paise / 100.0).toFixed(2);
                const accruedIntInr = (accruedInterestPaise / 100.0).toFixed(2);
                const totalOutInr = ((r.principal_outstanding_paise + accruedInterestPaise + (r.other_charges_paise || 0)) / 100.0).toFixed(2);
                dataRows.push([
                    r.id,
                    r.customer_name,
                    r.customer_phone || '-',
                    (0, dateRange_1.formatISODateToDisplay)(r.loan_date),
                    (0, dateRange_1.formatISODateToDisplay)(r.due_date),
                    (r.principal_paise / 100.0).toFixed(2),
                    r.interest_rate_percent,
                    r.status,
                    principalOutInr,
                    accruedIntInr,
                    totalOutInr,
                    ((r.total_valuation_paise || 0) / 100.0).toFixed(2),
                    r.created_by || '-',
                ]);
            }
            // Fetch pledged gold & silver weights for matching loans
            let weightWhere = 'WHERE l.id IN (SELECT id FROM loans ' + where.replace(/l\./g, '') + ')';
            const weightRow = db.prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN material = 'GOLD' THEN gross_weight_grams ELSE 0 END), 0) as gold_gross,
          COALESCE(SUM(CASE WHEN material = 'GOLD' THEN net_weight_grams ELSE 0 END), 0) as gold_net,
          COALESCE(SUM(CASE WHEN material = 'SILVER' THEN gross_weight_grams ELSE 0 END), 0) as silver_gross,
          COALESCE(SUM(CASE WHEN material = 'SILVER' THEN net_weight_grams ELSE 0 END), 0) as silver_net
        FROM loan_items
        ${weightWhere.replace(/l\.id/g, 'loan_id')}
      `).get(...params);
            const summary = [
                { label: 'Number of Loans in Period', value: rows.length, highlight: true },
                { label: 'Total Principal Disbursed', value: `₹${(totalDisbursedPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
                { label: 'Principal Outstanding', value: `₹${(totalPrincipalOutstandingPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: `Accrued Interest (as of ${(0, dateRange_1.formatISODateToDisplay)(asOfDate)})`, value: `₹${(totalAccruedInterestPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Total Outstanding Dues', value: `₹${((totalPrincipalOutstandingPaise + totalAccruedInterestPaise) / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
                { label: 'Total Collateral Valuation', value: `₹${(totalValuationPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Gold Net Weight Pledged', value: `${(weightRow?.gold_net || 0).toFixed(3)} g` },
                { label: 'Silver Net Weight Pledged', value: `${(weightRow?.silver_net || 0).toFixed(3)} g` },
                { label: 'Active Loans', value: activeCount },
                { label: 'Closed Loans', value: closedCount },
            ];
            return {
                reportType: typeUpper,
                title: isNewOnly ? 'New Loans Disbursed Report' : 'Loan Master Register',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Loan ID',
                    'Customer',
                    'Phone',
                    'Loan Date',
                    'Due Date',
                    'Principal (INR)',
                    'Rate %',
                    'Status',
                    'Principal Outstanding (INR)',
                    'Accrued Interest (INR)',
                    'Total Outstanding (INR)',
                    'Valuation (INR)',
                    'Created By',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 2. CLOSED_LOANS: Filtered by closure date
        if (typeUpper === 'CLOSED_LOANS') {
            let where = "WHERE l.status = 'CLOSED'";
            const params = [];
            if (fromDate) {
                where += ' AND date(l.closed_at) >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND date(l.closed_at) <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT l.*, c.full_name as customer_name, c.phone as customer_phone
        FROM loans l
        JOIN customers c ON l.customer_id = c.id
        ${where}
        ORDER BY l.closed_at DESC
      `).all(...params);
            let totalSettledPrincipalPaise = 0;
            const dataRows = [];
            for (const r of rows) {
                totalSettledPrincipalPaise += r.principal_paise;
                dataRows.push([
                    r.id,
                    r.customer_name,
                    r.customer_phone || '-',
                    (0, dateRange_1.formatISODateToDisplay)(r.loan_date),
                    (0, dateRange_1.formatISODateToDisplay)(r.closed_at),
                    (r.principal_paise / 100.0).toFixed(2),
                    r.interest_rate_percent,
                    r.status,
                    r.closed_by || r.created_by || '-',
                ]);
            }
            const summary = [
                { label: 'Number of Loans Closed', value: rows.length, highlight: true },
                { label: 'Total Principal Settled', value: `₹${(totalSettledPrincipalPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
            ];
            return {
                reportType: 'CLOSED_LOANS',
                title: 'Closed Loans Settlement Report',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Loan ID',
                    'Customer',
                    'Phone',
                    'Loan Date',
                    'Closure Date',
                    'Principal Settled (INR)',
                    'Interest Rate %',
                    'Status',
                    'Closed By',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 3. OVERDUE_LOANS: Loans overdue as of toDate
        if (typeUpper === 'OVERDUE_LOANS') {
            const rows = db.prepare(`
        SELECT l.*, c.full_name as customer_name, c.phone as customer_phone
        FROM loans l
        JOIN customers c ON l.customer_id = c.id
        WHERE (l.status = 'OVERDUE' OR (l.status IN ('ACTIVE', 'PARTIALLY_PAID') AND l.due_date <= ?))
        ${fromDate ? ' AND l.due_date >= ?' : ''}
        ORDER BY l.due_date ASC
      `).all(asOfDate, ...(fromDate ? [fromDate] : []));
            let overduePrincipalPaise = 0;
            let overdueInterestPaise = 0;
            const dataRows = [];
            for (const r of rows) {
                const calc = interestService_1.InterestService.calculateAccruedInterest(r, asOfDate);
                overduePrincipalPaise += r.principal_outstanding_paise;
                overdueInterestPaise += calc.interest_accrued_paise;
                const totalDueInr = ((r.principal_outstanding_paise + calc.interest_accrued_paise + (r.other_charges_paise || 0)) / 100.0).toFixed(2);
                dataRows.push([
                    r.id,
                    r.customer_name,
                    r.customer_phone || '-',
                    (0, dateRange_1.formatISODateToDisplay)(r.loan_date),
                    (0, dateRange_1.formatISODateToDisplay)(r.due_date),
                    (r.principal_outstanding_paise / 100.0).toFixed(2),
                    (calc.interest_accrued_paise / 100.0).toFixed(2),
                    totalDueInr,
                    r.status,
                    calc.elapsed_days + ' days',
                ]);
            }
            const summary = [
                { label: 'Total Overdue Loans', value: rows.length, highlight: true },
                { label: 'Overdue Principal', value: `₹${(overduePrincipalPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
                { label: `Accrued Interest (as of ${(0, dateRange_1.formatISODateToDisplay)(asOfDate)})`, value: `₹${(overdueInterestPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Total Overdue Dues', value: `₹${((overduePrincipalPaise + overdueInterestPaise) / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
            ];
            return {
                reportType: 'OVERDUE_LOANS',
                title: 'Overdue Loans Monitoring Report',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Loan ID',
                    'Customer',
                    'Phone',
                    'Loan Date',
                    'Due Date',
                    'Principal Due (INR)',
                    'Accrued Interest (INR)',
                    'Total Due (INR)',
                    'Status',
                    'Elapsed Days',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 4. PAYMENTS: Filtered by actual payment_date (repayment business date)
        if (typeUpper === 'PAYMENTS') {
            let where = 'WHERE 1=1';
            const params = [];
            if (fromDate) {
                where += ' AND p.payment_date >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND p.payment_date <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT p.*, l.principal_paise as original_loan_principal, c.full_name as customer_name, c.phone as customer_phone
        FROM payments p
        JOIN loans l ON p.loan_id = l.id
        JOIN customers c ON l.customer_id = c.id
        ${where}
        ORDER BY p.payment_date DESC, p.created_at DESC
      `).all(...params);
            let totalCollectedPaise = 0;
            let totalPrincipalPaidPaise = 0;
            let totalInterestPaidPaise = 0;
            let totalFeesPaidPaise = 0;
            let cashPaise = 0;
            let upiPaise = 0;
            let bankPaise = 0;
            let chequePaise = 0;
            const dataRows = [];
            for (const r of rows) {
                totalCollectedPaise += r.total_amount_paise;
                totalPrincipalPaidPaise += r.principal_paid_paise;
                totalInterestPaidPaise += r.interest_paid_paise;
                totalFeesPaidPaise += r.fees_paid_paise || 0;
                if (r.payment_mode === 'CASH')
                    cashPaise += r.total_amount_paise;
                else if (r.payment_mode === 'UPI')
                    upiPaise += r.total_amount_paise;
                else if (r.payment_mode === 'BANK_TRANSFER')
                    bankPaise += r.total_amount_paise;
                else if (r.payment_mode === 'CHEQUE')
                    chequePaise += r.total_amount_paise;
                dataRows.push([
                    r.receipt_no,
                    r.loan_id,
                    r.customer_name,
                    r.customer_phone || '-',
                    (0, dateRange_1.formatISODateToDisplay)(r.payment_date),
                    (r.total_amount_paise / 100.0).toFixed(2),
                    (r.principal_paid_paise / 100.0).toFixed(2),
                    (r.interest_paid_paise / 100.0).toFixed(2),
                    ((r.fees_paid_paise || 0) / 100.0).toFixed(2),
                    r.payment_mode,
                    r.reference_no || '-',
                    r.created_by || '-',
                ]);
            }
            const summary = [
                { label: 'Total Repayment Transactions', value: rows.length, highlight: true },
                { label: 'Total Amount Collected', value: `₹${(totalCollectedPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
                { label: 'Principal Repaid', value: `₹${(totalPrincipalPaidPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Interest Collected', value: `₹${(totalInterestPaidPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Fees/Charges Collected', value: `₹${(totalFeesPaidPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Cash Collections', value: `₹${(cashPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'UPI Collections', value: `₹${(upiPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Bank Collections', value: `₹${(bankPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Cheque Collections', value: `₹${(chequePaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
            ];
            return {
                reportType: 'PAYMENTS',
                title: 'Repayment Collections Report',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Receipt No',
                    'Loan ID',
                    'Customer',
                    'Phone',
                    'Payment Date',
                    'Total Paid (INR)',
                    'Principal Paid (INR)',
                    'Interest Paid (INR)',
                    'Fees Paid (INR)',
                    'Payment Mode',
                    'Reference No',
                    'Collected By',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 5. COLLATERAL: Filtered by loan_date of the pledge loan
        if (typeUpper === 'COLLATERAL') {
            let where = 'WHERE 1=1';
            const params = [];
            if (fromDate) {
                where += ' AND l.loan_date >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND l.loan_date <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT i.*, l.loan_date, l.status as loan_status, c.full_name as customer_name
        FROM loan_items i
        JOIN loans l ON i.loan_id = l.id
        JOIN customers c ON l.customer_id = c.id
        ${where}
        ORDER BY l.loan_date DESC, i.created_at DESC
      `).all(...params);
            let goldGross = 0;
            let goldNet = 0;
            let silverGross = 0;
            let silverNet = 0;
            let totalValuationPaise = 0;
            const dataRows = [];
            for (const r of rows) {
                totalValuationPaise += r.valuation_paise || 0;
                if (r.material === 'GOLD') {
                    goldGross += r.gross_weight_grams;
                    goldNet += r.net_weight_grams;
                }
                else if (r.material === 'SILVER') {
                    silverGross += r.gross_weight_grams;
                    silverNet += r.net_weight_grams;
                }
                const catDisplay = (r.category === 'Other Article' || r.category === 'Other') && r.custom_category
                    ? `Other Article — ${r.custom_category}`
                    : r.category;
                dataRows.push([
                    r.id,
                    r.loan_id,
                    r.customer_name,
                    (0, dateRange_1.formatISODateToDisplay)(r.loan_date),
                    catDisplay,
                    r.custom_category || '-',
                    r.material,
                    r.material_type || '-',
                    r.purity,
                    r.purity_percent != null ? r.purity_percent : '-',
                    r.gross_weight_grams.toFixed(3),
                    r.net_weight_grams.toFixed(3),
                    ((r.valuation_paise || 0) / 100.0).toFixed(2),
                    r.status,
                ]);
            }
            const summary = [
                { label: 'Total Articles Pledged', value: rows.length, highlight: true },
                { label: 'Total Gold Net Weight', value: `${goldNet.toFixed(3)} g`, highlight: true },
                { label: 'Total Gold Gross Weight', value: `${goldGross.toFixed(3)} g` },
                { label: 'Total Silver Net Weight', value: `${silverNet.toFixed(3)} g`, highlight: true },
                { label: 'Total Silver Gross Weight', value: `${silverGross.toFixed(3)} g` },
                { label: 'Total Collateral Valuation', value: `₹${(totalValuationPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
            ];
            return {
                reportType: 'COLLATERAL',
                title: 'Collateral & Bullion Register',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Item ID',
                    'Loan ID',
                    'Customer',
                    'Loan Date',
                    'Category',
                    'Custom Category',
                    'Material',
                    'Material Type',
                    'Purity',
                    'Purity %',
                    'Gross Wt (g)',
                    'Net Wt (g)',
                    'Valuation (INR)',
                    'Status',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 6. CUSTOMERS: Filtered by registration date
        if (typeUpper === 'CUSTOMERS') {
            let where = 'WHERE c.is_deleted = 0';
            const params = [];
            if (fromDate) {
                where += ' AND date(c.created_at) >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND date(c.created_at) <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT c.*,
               COUNT(l.id) as total_loans,
               COALESCE(SUM(CASE WHEN l.status IN ('ACTIVE', 'PARTIALLY_PAID', 'OVERDUE') THEN l.principal_outstanding_paise ELSE 0 END), 0) as total_active_principal
        FROM customers c
        LEFT JOIN loans l ON c.id = l.customer_id
        ${where}
        GROUP BY c.id
        ORDER BY c.created_at DESC
      `).all(...params);
            let totalActivePrincipal = 0;
            let totalLoansCount = 0;
            const dataRows = [];
            for (const r of rows) {
                totalActivePrincipal += r.total_active_principal || 0;
                totalLoansCount += r.total_loans || 0;
                dataRows.push([
                    r.id,
                    r.full_name,
                    r.phone,
                    `XXXX-XXXX-${r.aadhaar_last4}`,
                    r.city,
                    r.state,
                    (0, dateRange_1.formatISODateToDisplay)(r.created_at),
                    r.total_loans || 0,
                    ((r.total_active_principal || 0) / 100.0).toFixed(2),
                ]);
            }
            const summary = [
                { label: 'Registered Borrowers in Period', value: rows.length, highlight: true },
                { label: 'Total Associated Loans', value: totalLoansCount },
                { label: 'Active Outstanding Principal', value: `₹${(totalActivePrincipal / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
            ];
            return {
                reportType: 'CUSTOMERS',
                title: 'Borrower Customer Directory',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Customer ID',
                    'Full Name',
                    'Phone',
                    'Aadhaar Last 4',
                    'City',
                    'State',
                    'Registration Date',
                    'Total Loans',
                    'Active Principal (INR)',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 7. FINANCIAL: Filtered by transaction_date of loan_transactions
        if (typeUpper === 'FINANCIAL') {
            let where = 'WHERE 1=1';
            const params = [];
            if (fromDate) {
                where += ' AND t.transaction_date >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND t.transaction_date <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT t.*, c.full_name as customer_name
        FROM loan_transactions t
        JOIN loans l ON t.loan_id = l.id
        JOIN customers c ON l.customer_id = c.id
        ${where}
        ORDER BY t.transaction_date DESC, t.created_at DESC
      `).all(...params);
            let totalOutflowDebit = 0;
            let totalInflowCredit = 0;
            const dataRows = [];
            for (const r of rows) {
                totalOutflowDebit += r.debit_paise || 0;
                totalInflowCredit += r.credit_paise || 0;
                dataRows.push([
                    r.id,
                    (0, dateRange_1.formatISODateToDisplay)(r.transaction_date),
                    r.loan_id,
                    r.customer_name,
                    r.type,
                    r.payment_mode || '-',
                    ((r.debit_paise || 0) / 100.0).toFixed(2),
                    ((r.credit_paise || 0) / 100.0).toFixed(2),
                    (r.principal_balance_paise / 100.0).toFixed(2),
                    r.reference_no || '-',
                    r.description,
                ]);
            }
            const netCashFlowPaise = totalInflowCredit - totalOutflowDebit;
            const summary = [
                { label: 'Total Financial Transactions', value: rows.length, highlight: true },
                { label: 'Disbursements (Outflow)', value: `₹${(totalOutflowDebit / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Repayments (Inflow)', value: `₹${(totalInflowCredit / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Net Cash Flow', value: `₹${(netCashFlowPaise / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
            ];
            return {
                reportType: 'FINANCIAL',
                title: 'Financial Cash Flow & Ledger Report',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Tx ID',
                    'Date',
                    'Loan ID',
                    'Customer',
                    'Type',
                    'Payment Mode',
                    'Outflow / Debit (INR)',
                    'Inflow / Credit (INR)',
                    'Principal Balance (INR)',
                    'Reference No',
                    'Description',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 8. AUDIT: Filtered by actual system timestamp
        if (typeUpper === 'AUDIT') {
            let where = 'WHERE 1=1';
            const params = [];
            if (fromDate) {
                where += ' AND date(a.timestamp) >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND date(a.timestamp) <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT a.*
        FROM audit_logs a
        ${where}
        ORDER BY a.timestamp DESC
      `).all(...params);
            let loanEvents = 0;
            let paymentEvents = 0;
            let authEvents = 0;
            const dataRows = [];
            for (const r of rows) {
                if (r.module === 'LOANS')
                    loanEvents++;
                else if (r.module === 'PAYMENTS')
                    paymentEvents++;
                else if (r.module === 'AUTH')
                    authEvents++;
                dataRows.push([
                    r.timestamp,
                    r.username,
                    r.module,
                    r.action,
                    r.record_id || '-',
                    r.reason || '-',
                ]);
            }
            const summary = [
                { label: 'Total Audit Events in Period', value: rows.length, highlight: true },
                { label: 'Loan Operations', value: loanEvents },
                { label: 'Payment Operations', value: paymentEvents },
                { label: 'Security / Auth Events', value: authEvents },
            ];
            return {
                reportType: 'AUDIT',
                title: 'Tamper-Evident Audit & Operational Trail',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: ['Timestamp', 'User', 'Module', 'Action', 'Record ID', 'Reason / Notes'],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        // 9. DAILY_CLOSING: Filtered by closing_date
        if (typeUpper === 'DAILY_CLOSING') {
            let where = 'WHERE 1=1';
            const params = [];
            if (fromDate) {
                where += ' AND dc.closing_date >= ?';
                params.push(fromDate);
            }
            if (toDate) {
                where += ' AND dc.closing_date <= ?';
                params.push(toDate);
            }
            const rows = db.prepare(`
        SELECT dc.*
        FROM daily_closings dc
        ${where}
        ORDER BY dc.closing_date DESC
      `).all(...params);
            let totalDisbursed = 0;
            let totalCollected = 0;
            let totalNetFlow = 0;
            const dataRows = [];
            for (const r of rows) {
                totalDisbursed += r.total_disbursed_paise || 0;
                totalCollected += r.total_collected_paise || 0;
                totalNetFlow += r.net_cash_flow_paise || 0;
                dataRows.push([
                    (0, dateRange_1.formatISODateToDisplay)(r.closing_date),
                    ((r.total_disbursed_paise || 0) / 100.0).toFixed(2),
                    ((r.total_collected_paise || 0) / 100.0).toFixed(2),
                    ((r.cash_collected_paise || 0) / 100.0).toFixed(2),
                    ((r.upi_collected_paise || 0) / 100.0).toFixed(2),
                    ((r.bank_collected_paise || 0) / 100.0).toFixed(2),
                    ((r.cheque_collected_paise || 0) / 100.0).toFixed(2),
                    r.total_loans_opened || 0,
                    r.total_loans_closed || 0,
                    ((r.net_cash_flow_paise || 0) / 100.0).toFixed(2),
                    r.closed_by,
                ]);
            }
            const summary = [
                { label: 'Days Officially Closed', value: rows.length, highlight: true },
                { label: 'Cumulative Disbursed', value: `₹${(totalDisbursed / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Cumulative Collected', value: `₹${(totalCollected / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` },
                { label: 'Net Cash Flow', value: `₹${(totalNetFlow / 100.0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, highlight: true },
            ];
            return {
                reportType: 'DAILY_CLOSING',
                title: 'Daily Business Closings Register',
                reportingPeriod,
                fromDate,
                toDate,
                generatedAt,
                generatedBy,
                summary,
                headers: [
                    'Closing Date',
                    'Disbursed (INR)',
                    'Total Collected (INR)',
                    'Cash (INR)',
                    'UPI (INR)',
                    'Bank (INR)',
                    'Cheque (INR)',
                    'Loans Opened',
                    'Loans Closed',
                    'Net Cash Flow (INR)',
                    'Closed By',
                ],
                rows: dataRows,
                totalCount: rows.length,
            };
        }
        throw new Error(`Unsupported report type: ${reportType}`);
    }
    /**
     * Generates formatted CSV string for reports, embedding the reporting period in header
     * and filtering records strictly according to date parameters.
     */
    static exportReportToCSV(reportType, filter, options) {
        const data = this.getReportData(reportType, filter, options);
        const lines = [];
        // Header block required by Section 7
        lines.push(`"SwarnaRaksha — ${data.title}"`);
        lines.push(`"Reporting Period: ${data.reportingPeriod}"`);
        lines.push(`"Generated On: ${data.generatedAt}","Generated By: ${data.generatedBy || 'Staff'}"`);
        lines.push('');
        // Summary metrics line
        if (data.summary.length > 0) {
            const summaryPairs = data.summary.map((s) => `${s.label}: ${s.value}`).join(' | ');
            lines.push(`"Summary: ${summaryPairs}"`);
            lines.push('');
        }
        // Column Headers
        lines.push(data.headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(','));
        // Data rows
        for (const row of data.rows) {
            const line = row
                .map((v) => {
                if (v === null || v === undefined)
                    return '""';
                if (typeof v === 'number')
                    return v;
                return `"${String(v).replace(/"/g, '""')}"`;
            })
                .join(',');
            lines.push(line);
        }
        return lines.join('\n');
    }
    /**
     * Generates standalone, audit-ready HTML with high-fidelity print styling for PDF generation.
     */
    static generateReportHTML(reportType, filter, options) {
        const data = this.getReportData(reportType, filter, options);
        const settings = options?.businessSettings || settingService_1.SettingService.getSettings();
        const businessName = settings.business_name || 'SwarnaRaksha Jewellers';
        const tagline = settings.tagline || 'Trusted Gold & Silver Loans';
        const address = `${settings.address || ''}, ${settings.city || ''}, ${settings.state || ''} ${settings.pincode || ''}`
            .trim()
            .replace(/^,\s*|,\s*$/g, '');
        const phone = settings.phone || '';
        const gstin = settings.gst_number || '';
        const summaryCardsHtml = data.summary
            .map((s) => `
        <div style="background-color: ${s.highlight ? '#fef3c7' : '#f8fafc'}; border: 1px solid ${s.highlight ? '#f59e0b' : '#e2e8f0'}; border-radius: 8px; padding: 10px 14px; min-width: 160px; flex: 1;">
          <div style="font-size: 10px; color: ${s.highlight ? '#92400e' : '#64748b'}; text-transform: uppercase; font-weight: 600; letter-spacing: 0.5px;">${s.label}</div>
          <div style="font-size: 16px; font-weight: 700; color: ${s.highlight ? '#78350f' : '#0f172a'}; margin-top: 4px; font-family: monospace;">${s.value}</div>
        </div>
      `)
            .join('');
        const headersHtml = data.headers
            .map((h) => `
        <th style="background-color: #f1f5f9; color: #334155; font-size: 11px; font-weight: 700; text-transform: uppercase; padding: 8px 10px; border: 1px solid #cbd5e1; text-align: left; letter-spacing: 0.3px;">${h}</th>
      `)
            .join('');
        const rowsHtml = data.rows.length === 0
            ? `
        <tr>
          <td colspan="${data.headers.length}" style="text-align: center; padding: 32px 16px; color: #64748b; font-size: 13px; font-style: italic;">
            No records found for ${data.reportingPeriod}.
          </td>
        </tr>
      `
            : data.rows
                .map((row, idx) => `
          <tr style="background-color: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'}; page-break-inside: avoid;">
            ${row
                .map((cell) => `
              <td style="padding: 7px 10px; font-size: 11px; color: #1e293b; border: 1px solid #e2e8f0; font-family: ${typeof cell === 'number' || /^[0-9₹\.,\-\/]+$/.test(String(cell)) ? 'monospace' : 'inherit'};">${cell ?? '-'}</td>
            `)
                .join('')}
          </tr>
        `)
                .join('');
        return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${businessName} — ${data.title}</title>
  <style type="text/css">
    @page {
      size: A4 landscape;
      margin: 10mm 12mm;
    }
    *, *::before, *::after {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
      box-sizing: border-box !important;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background-color: #ffffff !important;
      color: #0f172a !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
      -webkit-font-smoothing: antialiased;
      width: 100% !important;
      line-height: 1.4;
    }
    #printable-report {
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding: 12px !important;
      background-color: #ffffff !important;
    }
    table {
      width: 100% !important;
      border-collapse: collapse !important;
      margin-top: 14px;
    }
    tr {
      page-break-inside: avoid !important;
    }
    th, td {
      border: 1px solid #cbd5e1 !important;
    }
    .page-break-avoid {
      page-break-inside: avoid !important;
    }
  </style>
</head>
<body>
  <div id="printable-report">
    <!-- Header Block -->
    <div style="border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start;">
      <div>
        <div style="font-size: 20px; font-weight: 800; color: #0f172a; text-transform: uppercase; letter-spacing: 0.5px;">${businessName}</div>
        <div style="font-size: 11px; color: #d97706; font-weight: 600; margin-top: 2px;">${tagline}</div>
        <div style="font-size: 10px; color: #475569; margin-top: 3px;">${address} ${phone ? `| Ph: ${phone}` : ''} ${gstin ? `| GSTIN: ${gstin}` : ''}</div>
      </div>
      <div style="text-align: right;">
        <div style="font-size: 16px; font-weight: 700; color: #b45309; text-transform: uppercase;">${data.title}</div>
        <div style="margin-top: 4px; display: inline-block; background-color: #fef3c7; color: #92400e; border: 1px solid #f59e0b; padding: 3px 10px; border-radius: 6px; font-size: 11px; font-weight: 700;">
          Reporting Period: ${data.reportingPeriod}
        </div>
        <div style="font-size: 10px; color: #64748b; margin-top: 4px;">
          Generated On: ${data.generatedAt} | By: ${data.generatedBy || 'Staff'}
        </div>
      </div>
    </div>

    <!-- Summary Metrics Grid -->
    <div style="margin-bottom: 16px;">
      <div style="font-size: 12px; font-weight: 700; color: #1e293b; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px;">
        Executive Summary (${data.reportingPeriod})
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 8px;">
        ${summaryCardsHtml}
      </div>
    </div>

    <!-- Data Table -->
    <div>
      <div style="display: flex; justify-content: space-between; align-items: baseline;">
        <span style="font-size: 12px; font-weight: 700; color: #1e293b; text-transform: uppercase; letter-spacing: 0.5px;">
          Itemized Records (${data.totalCount} matches)
        </span>
      </div>
      <table>
        <thead>
          <tr>
            ${headersHtml}
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>

    <!-- Footer -->
    <div style="margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 8px; display: flex; justify-content: space-between; font-size: 9px; color: #64748b;">
      <div>SwarnaRaksha Jewellery Vault Management • Offline Production Desktop • Confidential Audit Report</div>
      <div>Period: ${data.reportingPeriod}</div>
    </div>
  </div>
</body>
</html>`;
    }
}
exports.ReportService = ReportService;
