import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { initDatabase, closeDatabase, getDb } from '../electron/database/connection';
import { CustomerService } from '../electron/services/customerService';
import { LoanService } from '../electron/services/loanService';
import { PaymentService } from '../electron/services/paymentService';
import { AuditService } from '../electron/services/auditService';
import { ReportService } from '../electron/services/reportService';
import {
  getDateRangePreset,
  validateDateRange,
  formatReportingPeriod,
  formatISODateToDisplay,
} from '../electron/utils/dateRange';

describe('Custom Date Range Filtering for All Reports', () => {
  const testDbPath = path.join(process.cwd(), 'data', 'test_reports_date_range.sqlite');
  let db: any;

  beforeEach(() => {
    if (fs.existsSync(testDbPath)) {
      try {
        fs.unlinkSync(testDbPath);
      } catch {}
    }
    initDatabase(testDbPath);
    db = getDb();
  });

  afterEach(() => {
    closeDatabase();
    if (fs.existsSync(testDbPath)) {
      try {
        fs.unlinkSync(testDbPath);
      } catch {}
    }
  });

  // Helper to create customer
  function createTestCustomer(name = 'Rajesh Kumar', phone = '9876543210') {
    return CustomerService.createCustomer(
      {
        full_name: name,
        phone,
        aadhaar_number: '123456789012',
        address: '10 Gold Souk',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400001',
      },
      'usr-admin',
      'admin'
    );
  }

  // Helper to create loan
  function createTestLoan(customerId: string, loanDate: string, principalPaise = 5000000, reason = 'Standard loan') {
    return LoanService.createLoan(
      {
        customer_id: customerId,
        loan_date: loanDate,
        start_date: loanDate,
        due_date: '2026-12-31',
        principal_paise: principalPaise,
        interest_rate_percent: 2.0,
        interest_period: 'MONTHLY',
        interest_method: 'MONTHLY_SIMPLE',
        ltv_percent: 75.0,
        payment_mode: 'CASH',
        backdate_reason: reason,
        items: [
          {
            category: 'Chain',
            description: '22K Gold Chain',
            material: 'GOLD',
            purity: '22K',
            gross_weight_grams: 50.0,
            stone_weight_grams: 0.5,
            rate_per_gram_paise: 700000,
            allocated_loan_paise: principalPaise,
          },
        ],
      },
      'usr-admin',
      'admin',
      'OWNER'
    );
  }

  /**
   * Test A — Custom Range
   * Select: From: 01-09-2026 To: 30-09-2026.
   * Verify that only events within September are included in the applicable report.
   */
  it('Test A: Custom Range filters only events occurring within the period', () => {
    const cust = createTestCustomer();

    // Create loans in August, September, and October
    const loanAug = createTestLoan(cust.id, '2026-08-15', 3000000);
    const loanSep1 = createTestLoan(cust.id, '2026-09-05', 4000000);
    const loanSep2 = createTestLoan(cust.id, '2026-09-20', 6000000);
    const loanOct = createTestLoan(cust.id, '2026-10-10', 8000000);

    const reportSep = ReportService.getReportData('LOANS', {
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });

    expect(reportSep.totalCount).toBe(2);
    expect(reportSep.rows.map((r) => r[0])).toContain(loanSep1.id);
    expect(reportSep.rows.map((r) => r[0])).toContain(loanSep2.id);
    expect(reportSep.rows.map((r) => r[0])).not.toContain(loanAug.id);
    expect(reportSep.rows.map((r) => r[0])).not.toContain(loanOct.id);

    // Verify summary metric reflects only September loans (₹40,000 + ₹60,000 = ₹1,00,000)
    const disbursedMetric = reportSep.summary.find((s) => s.label === 'Total Principal Disbursed');
    expect(disbursedMetric?.value).toContain('1,00,000.00');
  });

  /**
   * Test B — Inclusive End Date
   * Create or use an event dated on the selected To Date.
   * Verify that it is included.
   */
  it('Test B: Inclusive End Date includes transactions occurring on the exact To Date', () => {
    const cust = createTestCustomer();

    // Loan on start date, loan on end date, loan after end date
    const loanStart = createTestLoan(cust.id, '2026-09-01', 2000000);
    const loanEnd = createTestLoan(cust.id, '2026-09-30', 5000000);
    const loanAfter = createTestLoan(cust.id, '2026-10-01', 3000000);

    const report = ReportService.getReportData('LOANS', {
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });

    expect(report.totalCount).toBe(2);
    expect(report.rows.map((r) => r[0])).toContain(loanStart.id);
    expect(report.rows.map((r) => r[0])).toContain(loanEnd.id);
    expect(report.rows.map((r) => r[0])).not.toContain(loanAfter.id);
  });

  /**
   * Test C — Backdated Loan
   * Use a loan whose business date is in June but whose entry timestamp is in October.
   * Verify that it appears in a June loan report but that its entry event is reported according to the October timestamp in an audit report.
   */
  it('Test C: Backdated Loan appears in June business report and October audit report', () => {
    const cust = createTestCustomer();

    // Create loan with business date 2026-06-15
    const loan = createTestLoan(cust.id, '2026-06-15', 5000000, 'Backdated manual ledger entry');

    // System entry timestamp is now (in October 2026)
    // Verify loan record
    const loanInDb = db.prepare('SELECT * FROM loans WHERE id = ?').get(loan.id) as any;
    expect(loanInDb.loan_date).toBe('2026-06-15');
    expect(loanInDb.created_at.startsWith('2026-10')).toBe(true);

    // 1. Check June 2026 Loans Report -> MUST include the loan
    const juneLoanReport = ReportService.getReportData('LOANS', {
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
    });
    expect(juneLoanReport.rows.map((r) => r[0])).toContain(loan.id);

    // 2. Check October 2026 Loans Report -> MUST NOT include the loan in business loan_date filtering
    const octLoanReport = ReportService.getReportData('LOANS', {
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
    });
    expect(octLoanReport.rows.map((r) => r[0])).not.toContain(loan.id);

    // 3. Check October 2026 Audit Report -> MUST include creation audit event by actual system timestamp
    const octAuditReport = ReportService.getReportData('AUDIT', {
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
    });
    const loanCreationLog = octAuditReport.rows.find(
      (r) => r[4] === loan.id && r[3] === 'CREATE_BACKDATED_LOAN' && r[2] === 'LOANS'
    );
    expect(loanCreationLog).toBeDefined();

    // 4. June Audit Report -> MUST NOT have the creation event from October
    const juneAuditReport = ReportService.getReportData('AUDIT', {
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
    });
    const juneLog = juneAuditReport.rows.find((r) => r[4] === loan.id);
    expect(juneLog).toBeUndefined();
  });

  /**
   * Test D — Repayment Date
   * Use a loan created in June with a repayment recorded in September.
   * Verify that the repayment appears in the September repayment report.
   */
  it('Test D: Repayment appears in the September report regardless of original June loan date', () => {
    const cust = createTestCustomer();

    // Create loan in June
    const loan = createTestLoan(cust.id, '2026-06-10', 10000000); // ₹1,00,000

    // Record repayment on September 15
    const payment = PaymentService.recordPayment(
      {
        loan_id: loan.id,
        payment_amount_paise: 2500000, // ₹25,000
        payment_mode: 'UPI',
        payment_date: '2026-09-15',
        reference_no: 'UPI-SEP-9988',
      },
      'usr-admin',
      'admin'
    );

    // 1. September Repayment Report -> MUST contain the payment
    const sepPaymentReport = ReportService.getReportData('PAYMENTS', {
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });
    expect(sepPaymentReport.totalCount).toBe(1);
    expect(sepPaymentReport.rows[0][0]).toBe(payment.payment.receipt_no);
    expect(sepPaymentReport.rows[0][1]).toBe(loan.id);
    expect(sepPaymentReport.rows[0][5]).toBe('25000.00'); // Total paid INR

    // 2. June Repayment Report -> MUST NOT contain the September payment
    const junePaymentReport = ReportService.getReportData('PAYMENTS', {
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
    });
    expect(junePaymentReport.totalCount).toBe(0);
  });

  /**
   * Test E — Presets
   * Verify: Today, Yesterday, Last 7 Days, Last 30 Days, This Month, Previous Month,
   * This Quarter, Previous Quarter, Current Financial Year, Previous Financial Year, All Time.
   */
  it('Test E: Presets resolve correct date boundaries according to Indian business standards', () => {
    // Reference base date: 21 October 2026 (Wednesday)
    const baseDate = new Date(2026, 9, 21); // Month is 0-indexed, 9 = October

    // 1. TODAY
    const todayPreset = getDateRangePreset('TODAY', baseDate);
    expect(todayPreset.fromDate).toBe('2026-10-21');
    expect(todayPreset.toDate).toBe('2026-10-21');

    // 2. YESTERDAY
    const yesterdayPreset = getDateRangePreset('YESTERDAY', baseDate);
    expect(yesterdayPreset.fromDate).toBe('2026-10-20');
    expect(yesterdayPreset.toDate).toBe('2026-10-20');

    // 3. LAST_7_DAYS
    const last7Days = getDateRangePreset('LAST_7_DAYS', baseDate);
    expect(last7Days.fromDate).toBe('2026-10-15');
    expect(last7Days.toDate).toBe('2026-10-21');

    // 4. LAST_30_DAYS
    const last30Days = getDateRangePreset('LAST_30_DAYS', baseDate);
    expect(last30Days.fromDate).toBe('2026-09-22');
    expect(last30Days.toDate).toBe('2026-10-21');

    // 5. THIS_MONTH
    const thisMonth = getDateRangePreset('THIS_MONTH', baseDate);
    expect(thisMonth.fromDate).toBe('2026-10-01');
    expect(thisMonth.toDate).toBe('2026-10-31');

    // 6. PREVIOUS_MONTH
    const prevMonth = getDateRangePreset('PREVIOUS_MONTH', baseDate);
    expect(prevMonth.fromDate).toBe('2026-09-01');
    expect(prevMonth.toDate).toBe('2026-09-30');

    // 7. THIS_QUARTER (Q3: Oct 1 - Dec 31)
    const thisQuarter = getDateRangePreset('THIS_QUARTER', baseDate);
    expect(thisQuarter.fromDate).toBe('2026-10-01');
    expect(thisQuarter.toDate).toBe('2026-12-31');

    // 8. PREVIOUS_QUARTER (Q2: Jul 1 - Sep 30)
    const prevQuarter = getDateRangePreset('PREVIOUS_QUARTER', baseDate);
    expect(prevQuarter.fromDate).toBe('2026-07-01');
    expect(prevQuarter.toDate).toBe('2026-09-30');

    // 9. THIS_FINANCIAL_YEAR (Indian FY 2026-2027: 1 April 2026 to 31 March 2027)
    const thisFY = getDateRangePreset('THIS_FINANCIAL_YEAR', baseDate);
    expect(thisFY.fromDate).toBe('2026-04-01');
    expect(thisFY.toDate).toBe('2027-03-31');

    // 10. PREVIOUS_FINANCIAL_YEAR (Indian FY 2025-2026: 1 April 2025 to 31 March 2026)
    const prevFY = getDateRangePreset('PREVIOUS_FINANCIAL_YEAR', baseDate);
    expect(prevFY.fromDate).toBe('2025-04-01');
    expect(prevFY.toDate).toBe('2026-03-31');

    // Also verify FY calculation when base date is in Jan/Feb/March (e.g. 15 February 2027)
    const febDate = new Date(2027, 1, 15);
    const febThisFY = getDateRangePreset('THIS_FINANCIAL_YEAR', febDate);
    expect(febThisFY.fromDate).toBe('2026-04-01');
    expect(febThisFY.toDate).toBe('2027-03-31');

    // 11. ALL_TIME
    const allTime = getDateRangePreset('ALL_TIME', baseDate);
    expect(allTime.fromDate).toBe('');
    expect(allTime.toDate).toBe('');
    expect(formatReportingPeriod(allTime.fromDate, allTime.toDate)).toBe('All Time (Complete History)');
  });

  /**
   * Test F — Invalid Range
   * Select a From Date later than the To Date.
   * Verify that the system blocks report generation and displays a validation message.
   */
  it('Test F: Rejects invalid range when From Date is after To Date', () => {
    const invalidValidation = validateDateRange('2026-10-31', '2026-10-01');
    expect(invalidValidation.isValid).toBe(false);
    expect(invalidValidation.error).toBe('From Date cannot be later than To Date.');

    // ReportService must throw validation error
    expect(() => {
      ReportService.getReportData('LOANS', {
        fromDate: '2026-10-31',
        toDate: '2026-10-01',
      });
    }).toThrow('From Date cannot be later than To Date.');

    expect(() => {
      ReportService.exportReportToCSV('LOANS', {
        fromDate: '2026-10-31',
        toDate: '2026-10-01',
      });
    }).toThrow('From Date cannot be later than To Date.');
  });

  /**
   * Test G — PDF Export
   * Generate a report using a custom range.
   * Verify that:
   * - Only matching records are present.
   * - Summary metrics are correct.
   * - The selected reporting period is displayed.
   * - The report is formatted properly.
   */
  it('Test G: PDF Export HTML contains reporting period, matching records, metrics and print styles', () => {
    const cust = createTestCustomer();
    const loanSep = createTestLoan(cust.id, '2026-09-15', 5000000);
    const loanAug = createTestLoan(cust.id, '2026-08-15', 3000000);

    const html = ReportService.generateReportHTML(
      'LOANS',
      {
        fromDate: '2026-09-01',
        toDate: '2026-09-30',
      },
      { generatedBy: 'TestAdmin' }
    );

    // 1. Check reporting period is displayed prominently in header
    expect(html).toContain('Reporting Period: 01-09-2026 to 30-09-2026');

    // 2. Check that only September loan is present, not August
    expect(html).toContain(loanSep.id);
    expect(html).not.toContain(loanAug.id);

    // 3. Check summary metrics
    expect(html).toContain('₹50,000.00'); // Principal disbursed
    expect(html).toContain('Executive Summary');

    // 4. Check print styling and metadata
    expect(html).toContain('@page');
    expect(html).toContain('size: A4 landscape');
    expect(html).toContain('-webkit-print-color-adjust: exact');
    expect(html).toContain('TestAdmin');
  });

  /**
   * Test H — CSV Export
   * Export the same report as CSV.
   * Verify that the contents match the filtered report rather than containing unfiltered records.
   */
  it('Test H: CSV export includes header metadata, reporting period, and strictly filtered records', () => {
    const cust = createTestCustomer();
    const loanSep = createTestLoan(cust.id, '2026-09-15', 5000000);
    const loanAug = createTestLoan(cust.id, '2026-08-15', 3000000);

    const csv = ReportService.exportReportToCSV('LOANS', {
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });

    const lines = csv.split('\n');

    // Verify reporting period appears in header
    expect(lines[0]).toContain('SwarnaRaksha — Loan Master Register');
    expect(lines[1]).toContain('Reporting Period: 01-09-2026 to 30-09-2026');

    // Verify filtered records
    expect(csv).toContain(loanSep.id);
    expect(csv).not.toContain(loanAug.id);
  });

  /**
   * Test I — Empty Range
   * Select a valid period with no matching transactions.
   * Verify that an appropriate empty report or message is produced.
   */
  it('Test I: Empty range produces 0 records and empty-state messaging', () => {
    const cust = createTestCustomer();
    createTestLoan(cust.id, '2026-09-15', 5000000);

    // Filter for an empty month (January 2025)
    const report = ReportService.getReportData('LOANS', {
      fromDate: '2025-01-01',
      toDate: '2025-01-31',
    });

    expect(report.totalCount).toBe(0);
    expect(report.rows).toHaveLength(0);

    // Check HTML empty state message
    const html = ReportService.generateReportHTML('LOANS', {
      fromDate: '2025-01-01',
      toDate: '2025-01-31',
    });
    expect(html).toContain('No records found for 01-01-2025 to 31-01-2025.');
  });

  /**
   * Test J — Regression Testing
   * Verify that existing reporting, loan balances, interest calculations,
   * repayments, and audit logging remain completely functional.
   */
  it('Test J: Regression tests confirm existing operations and unparameterized calls remain 100% intact', () => {
    const cust = createTestCustomer('Ananya Sen', '9898989898');
    const loan = createTestLoan(cust.id, '2026-05-01', 10000000); // ₹1,00,000

    // 1. Verify getDashboardStats with NO parameters returns current stats as before
    const defaultStats = ReportService.getDashboardStats();
    expect(defaultStats.active_loans_count).toBe(1);
    expect(defaultStats.principal_outstanding_paise).toBe(10000000);
    expect(defaultStats.total_disbursed_paise).toBe(10000000);

    // 2. Make a repayment
    const payment = PaymentService.recordPayment(
      {
        loan_id: loan.id,
        payment_amount_paise: 2000000, // ₹20,000
        payment_mode: 'CASH',
        payment_date: '2026-05-15',
      },
      'usr-admin',
      'admin'
    );
    expect(payment.payment.receipt_no).toBeDefined();

    // 3. Verify ALL_TIME exportReportToCSV backwards compatibility (no filter argument)
    const defaultCsv = ReportService.exportReportToCSV('LOANS');
    expect(defaultCsv).toContain(loan.id);
    expect(defaultCsv).toContain('All Time (Complete History)');

    // 4. Verify Financial ledger report contains disbursement, interest accrual, and repayment
    const finReport = ReportService.getReportData('FINANCIAL', {
      fromDate: '2026-05-01',
      toDate: '2026-05-31',
    });
    expect(finReport.totalCount).toBe(3); // 1 DISBURSEMENT + 1 INTEREST_ACCRUAL + 1 REPAYMENT
    const types = finReport.rows.map((r) => r[4]);
    expect(types).toContain('DISBURSEMENT');
    expect(types).toContain('INTEREST_ACCRUAL');
    expect(types).toContain('REPAYMENT');
  });
});
