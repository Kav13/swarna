import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { LoanService } from '../electron/services/loanService';
import { CustomerService } from '../electron/services/customerService';
import { AuthService, PERMISSIONS } from '../electron/services/authService';
import { PaymentService } from '../electron/services/paymentService';
import { getDb, initDatabase, closeDatabase } from '../electron/database/connection';
import fs from 'fs';
import path from 'path';

describe('Loan Directory — Deletion and Remarks Workflow', () => {
  const testDbPath = path.join(process.cwd(), 'data', 'test_loan_delete_and_remarks.sqlite');
  let owner: any;
  let executive: any;
  let customer: any;

  beforeEach(() => {
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    initDatabase(testDbPath);

    owner = AuthService.createFirstOwner({
      username: 'shopowner',
      password: 'password123',
      full_name: 'Shop Owner',
    });

    executive = AuthService.createUser(
      {
        username: 'staff1',
        password: 'password123',
        full_name: 'Staff Worker',
        role: 'EXECUTIVE',
      },
      owner.id,
      owner.username
    );

    customer = CustomerService.createCustomer(
      {
        full_name: 'Kavya Shukla',
        phone: '9876543210',
        aadhaar_number: '123456789012',
        address: '22 Swarna Avenue',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      },
      owner.id,
      owner.username
    );
  });

  afterEach(() => {
    closeDatabase();
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  });

  function createTestLoan(principalPaise = 30000000, initialRemarks?: string) {
    return LoanService.createLoan(
      {
        customer_id: customer.id,
        loan_date: '2026-04-01',
        start_date: '2026-04-01',
        due_date: '2026-10-01',
        principal_paise: principalPaise,
        interest_rate_percent: 1.5,
        interest_period: 'MONTHLY',
        interest_method: 'MONTHLY_SIMPLE',
        min_interest_days: 0,
        grace_period_days: 0,
        ltv_percent: 75,
        payment_mode: 'CASH',
        backdate_reason: 'Testing loan for delete and remarks',
        remarks: initialRemarks,
        items: [
          {
            category: 'Bangles',
            description: '22K Gold Bangles',
            material: 'GOLD',
            purity: '22K',
            gross_weight_grams: 80,
            stone_weight_grams: 0,
            rate_per_gram_paise: 600000,
            allocated_loan_paise: principalPaise,
          },
        ],
      },
      owner.id,
      owner.username,
      owner.role
    );
  }

  function createDraftLoan(loanId: string, principalPaise = 20000000, remarks?: string) {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO loans (
        id, customer_id, loan_date, start_date, due_date,
        principal_paise, interest_rate_percent, interest_period, interest_method,
        min_interest_days, grace_period_days, processing_fee_paise, other_charges_paise,
        principal_outstanding_paise, interest_outstanding_paise,
        status, ltv_percent, total_valuation_paise, is_override,
        remarks, created_by, created_at
      ) VALUES (
        ?, ?, '2026-05-01', '2026-05-01', '2026-11-01',
        ?, 1.5, 'MONTHLY', 'MONTHLY_SIMPLE',
        15, 7, 0, 0,
        ?, 0,
        'DRAFT', 75, 40000000, 0,
        ?, ?, ?
      )
    `).run(loanId, customer.id, principalPaise, principalPaise, remarks || null, owner.username, now);

    db.prepare(`
      INSERT INTO loan_items (
        id, loan_id, category, description, material, purity,
        gross_weight_grams, stone_weight_grams, net_weight_grams,
        rate_per_gram_paise, valuation_paise, max_loan_paise, allocated_loan_paise,
        condition, status, created_at
      ) VALUES (
        ?, ?, 'Ring', 'Draft Gold Ring', 'GOLD', '22K',
        10, 0, 10,
        600000, 6000000, 4500000, ?,
        'GOOD', 'PLEDGED', ?
      )
    `).run(`${loanId}-ITM-1`, loanId, principalPaise, now);

    return LoanService.getLoanById(loanId)!;
  }

  describe('Feature 2 — Add and Edit Loan Remarks', () => {
    it('saves and updates remarks for a specific loan without affecting other loans', () => {
      const loanA = createTestLoan(10000000, 'Original remarks for Loan A');
      const loanB = createTestLoan(20000000, 'Original remarks for Loan B');

      expect(loanA.remarks).toBe('Original remarks for Loan A');
      expect(loanB.remarks).toBe('Original remarks for Loan B');

      // Update remarks on Loan A
      const res = LoanService.updateLoanRemarks(
        loanA.id,
        'Updated remarks for Loan A: Customer requested quarterly statement',
        owner.id,
        owner.username,
        owner.role
      );

      expect(res.success).toBe(true);
      expect(res.remarks).toBe('Updated remarks for Loan A: Customer requested quarterly statement');

      // Verify Loan A has updated remarks
      const fetchedA = LoanService.getLoanById(loanA.id);
      expect(fetchedA?.remarks).toBe('Updated remarks for Loan A: Customer requested quarterly statement');

      // Verify Loan B remains strictly unchanged
      const fetchedB = LoanService.getLoanById(loanB.id);
      expect(fetchedB?.remarks).toBe('Original remarks for Loan B');
    });

    it('records an audit log event upon editing remarks', () => {
      const loan = createTestLoan(15000000, 'Initial note');

      LoanService.updateLoanRemarks(
        loan.id,
        'Appraised by senior gemologist',
        owner.id,
        owner.username,
        owner.role
      );

      const db = getDb();
      const auditLog = db.prepare(`
        SELECT * FROM audit_logs 
        WHERE record_id = ? AND action = 'UPDATE_LOAN_REMARKS'
        ORDER BY timestamp DESC LIMIT 1
      `).get(loan.id) as any;

      expect(auditLog).toBeDefined();
      expect(auditLog.user_id).toBe(owner.id);
      expect(auditLog.username).toBe(owner.username);
      const oldVal = JSON.parse(auditLog.previous_value);
      const newVal = JSON.parse(auditLog.new_value);
      expect(oldVal.remarks).toBe('Initial note');
      expect(newVal.remarks).toBe('Appraised by senior gemologist');
    });

    it('enforces RBAC permissions for updating loan remarks', () => {
      const loan = createTestLoan(10000000);

      // Executive has EDIT_LOAN_REMARKS by default
      const execRes = LoanService.updateLoanRemarks(
        loan.id,
        'Executive added this remark',
        executive.id,
        executive.username,
        executive.role
      );
      expect(execRes.success).toBe(true);

      // Now revoke EDIT_LOAN_REMARKS from executive
      AuthService.setUserPermission(executive.id, PERMISSIONS.EDIT_LOAN_REMARKS, false);

      expect(() =>
        LoanService.updateLoanRemarks(
          loan.id,
          'Unauthorized attempt',
          executive.id,
          executive.username,
          executive.role
        )
      ).toThrow('Access Denied: You do not have permission to edit loan remarks.');
    });
  });

  describe('Feature 1 — Delete Loan & Financial Safety', () => {
    it('Case B — prevents deletion of disbursed loans with financial transactions', () => {
      const disbursedLoan = createTestLoan(30000000); // createLoan records initial DISBURSEMENT transaction

      // Check eligibility
      const eligibility = LoanService.checkLoanDeletionEligibility(disbursedLoan.id);
      expect(eligibility.eligible).toBe(false);
      expect(eligibility.code).toBe('HAS_TRANSACTIONS');
      expect(eligibility.message).toBe(
        'This loan has financial transaction history and cannot be permanently deleted. Use the authorized cancellation or correction workflow while preserving the original ledger and audit history.'
      );

      // Attempt deletion should throw the exact same safety message
      expect(() =>
        LoanService.deleteLoan(
          disbursedLoan.id,
          'Attempting to delete active disbursed loan',
          owner.id,
          owner.username,
          owner.role
        )
      ).toThrow(
        'This loan has financial transaction history and cannot be permanently deleted. Use the authorized cancellation or correction workflow while preserving the original ledger and audit history.'
      );

      // Loan and its collateral must remain intact
      const loanStillExists = LoanService.getLoanById(disbursedLoan.id);
      expect(loanStillExists).not.toBeNull();
    });

    it('Case B — prevents deletion of loans that have received repayments', () => {
      const loan = createTestLoan(20000000);

      // Record a partial payment
      PaymentService.recordPayment(
        {
          loan_id: loan.id,
          payment_date: '2026-05-01',
          payment_amount_paise: 500000,
          payment_mode: 'CASH',
        },
        owner.id,
        owner.username
      );

      const eligibility = LoanService.checkLoanDeletionEligibility(loan.id);
      expect(eligibility.eligible).toBe(false);
      expect(eligibility.code).toBe('HAS_TRANSACTIONS');

      expect(() =>
        LoanService.deleteLoan(
          loan.id,
          'Attempting to delete loan with payment',
          owner.id,
          owner.username,
          owner.role
        )
      ).toThrow('This loan has financial transaction history and cannot be permanently deleted.');
    });

    it('Case C — prevents deletion of closed loans', () => {
      const loan = createTestLoan(10000000);

      // Simulate loan closure
      const db = getDb();
      db.prepare(`
        UPDATE loans 
        SET status = 'CLOSED', closed_at = '2026-06-01T10:00:00.000Z', closed_by = 'shopowner'
        WHERE id = ?
      `).run(loan.id);

      const eligibility = LoanService.checkLoanDeletionEligibility(loan.id);
      expect(eligibility.eligible).toBe(false);
      expect(eligibility.code).toBe('CLOSED');
      expect(eligibility.message).toBe(
        'Closed loans must retain their historical records, repayment history, ledger, and closure information and cannot be permanently deleted.'
      );

      expect(() =>
        LoanService.deleteLoan(
          loan.id,
          'Attempting to delete closed loan',
          owner.id,
          owner.username,
          owner.role
        )
      ).toThrow(
        'Closed loans must retain their historical records, repayment history, ledger, and closure information and cannot be permanently deleted.'
      );
    });

    it('Case A — allows Owner to delete a draft/erroneous loan with zero financial transactions', () => {
      const draftLoan = createDraftLoan('LN-DRAFT-001', 25000000, 'Draft test loan');

      // Verify draft loan has 0 transactions
      const eligibility = LoanService.checkLoanDeletionEligibility(draftLoan.id);
      expect(eligibility.eligible).toBe(true);
      expect(eligibility.code).toBe('ELIGIBLE');

      // Deletion requires mandatory reason
      expect(() =>
        LoanService.deleteLoan(
          draftLoan.id,
          '   ',
          owner.id,
          owner.username,
          owner.role
        )
      ).toThrow('A mandatory reason is required to delete a loan record.');

      // Perform valid deletion
      const deleteRes = LoanService.deleteLoan(
        draftLoan.id,
        'Customer changed mind before disbursement and contract signing',
        owner.id,
        owner.username,
        owner.role
      );

      expect(deleteRes.success).toBe(true);
      expect(deleteRes.loanId).toBe(draftLoan.id);

      // Verify loan and items are physically deleted
      const checkLoan = LoanService.getLoanById(draftLoan.id);
      expect(checkLoan).toBeNull();

      const db = getDb();
      const itemsCount = db.prepare('SELECT COUNT(*) as count FROM loan_items WHERE loan_id = ?').get(draftLoan.id) as { count: number };
      expect(itemsCount.count).toBe(0);

      // Verify customer record is preserved
      const customerRecord = CustomerService.getCustomerById(customer.id);
      expect(customerRecord).not.toBeNull();

      // Verify audit trail logged the deletion
      const auditLog = db.prepare(`
        SELECT * FROM audit_logs 
        WHERE record_id = ? AND action = 'DELETE_LOAN'
      `).get(draftLoan.id) as any;

      expect(auditLog).toBeDefined();
      expect(auditLog.reason).toContain('Customer changed mind before disbursement');
      const oldSnapshot = JSON.parse(auditLog.previous_value);
      expect(oldSnapshot.id).toBe(draftLoan.id);
      expect(oldSnapshot.principal_paise).toBe(25000000);
    });

    it('enforces RBAC permissions for loan deletion', () => {
      const draftLoan = createDraftLoan('LN-DRAFT-002', 15000000);

      // Executive without DELETE_LOAN permission must be rejected
      expect(() =>
        LoanService.deleteLoan(
          draftLoan.id,
          'Staff attempt to delete',
          executive.id,
          executive.username,
          executive.role
        )
      ).toThrow('Access Denied: Only Owner or authorized staff with DELETE_LOAN permission can delete loans.');

      // Owner explicitly grants DELETE_LOAN permission to this executive
      AuthService.setUserPermission(executive.id, PERMISSIONS.DELETE_LOAN, true);

      // Now executive can delete eligible draft loan
      const res = LoanService.deleteLoan(
        draftLoan.id,
        'Authorized staff deletion of cancelled draft',
        executive.id,
        executive.username,
        executive.role
      );

      expect(res.success).toBe(true);
      expect(LoanService.getLoanById(draftLoan.id)).toBeNull();
    });
  });
});
