import React, { useState, useEffect } from 'react';
import {
  Coins,
  Search,
  Filter,
  PlusCircle,
  Eye,
  Calendar,
  AlertTriangle,
  ArrowRight,
  Trash2,
  FileText,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { Loan, LoanStatus } from '../types';
import { formatINR } from '../utils/currency';
import { formatDate } from '../utils/dates';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { useAuth } from '../context/AuthContext';
import { api } from '../api';

interface LoansListViewProps {
  initialStatus?: LoanStatus;
  onSelectLoan: (loanId: string) => void;
  onNewLoan: () => void;
  onRecordPayment?: (loanId: string) => void;
}

export const LoansListView: React.FC<LoansListViewProps> = ({
  initialStatus,
  onSelectLoan,
  onNewLoan,
  onRecordPayment,
}) => {
  const { hasPermission, isOwner } = useAuth();
  const canDeleteLoan = isOwner || hasPermission('DELETE_LOAN');
  const canEditRemarks = isOwner || hasPermission('EDIT_LOAN_REMARKS');

  const [loans, setLoans] = useState<Loan[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus || 'ALL');
  const [search, setSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);

  // Remarks Modal State
  const [remarksModalOpen, setRemarksModalOpen] = useState<boolean>(false);
  const [selectedRemarksLoan, setSelectedRemarksLoan] = useState<Loan | null>(null);
  const [remarksText, setRemarksText] = useState<string>('');
  const [savingRemarks, setSavingRemarks] = useState<boolean>(false);
  const [remarksError, setRemarksError] = useState<string>('');

  // Delete Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [selectedDeleteLoan, setSelectedDeleteLoan] = useState<Loan | null>(null);
  const [deleteReason, setDeleteReason] = useState<string>('');
  const [deletingLoan, setDeletingLoan] = useState<boolean>(false);
  const [deleteEligibility, setDeleteEligibility] = useState<{
    loading: boolean;
    eligible: boolean;
    code?: string;
    message?: string;
  }>({ loading: false, eligible: true });
  const [deleteError, setDeleteError] = useState<string>('');
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string>('');

  const fetchLoans = async () => {
    setLoading(true);
    try {
      if (window.api) {
        await window.api.loans.refreshOverdueStatuses();
        const filters: any = { search, limit: 100, offset: 0 };
        if (statusFilter !== 'ALL') filters.status = statusFilter;

        const res = await window.api.loans.getLoans(filters);
        setLoans(res.loans || []);
        setTotal(res.total || 0);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLoans();
  }, [statusFilter, search]);

  const handleOpenRemarksModal = (loan: Loan) => {
    setSelectedRemarksLoan(loan);
    setRemarksText(loan.remarks || '');
    setRemarksError('');
    setRemarksModalOpen(true);
  };

  const handleSaveRemarks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRemarksLoan) return;

    setSavingRemarks(true);
    setRemarksError('');
    try {
      if (window.api) {
        await window.api.loans.updateLoanRemarks(selectedRemarksLoan.id, remarksText);
      }
      // Update local state directly for responsive feedback
      setLoans((prev) =>
        prev.map((l) =>
          l.id === selectedRemarksLoan.id ? { ...l, remarks: remarksText.trim() || undefined } : l
        )
      );
      setRemarksModalOpen(false);
      setActionSuccessMsg(`Remarks for loan ${selectedRemarksLoan.id} updated successfully.`);
      setTimeout(() => setActionSuccessMsg(''), 4000);
    } catch (err: any) {
      setRemarksError(err?.message || 'Failed to update remarks.');
    } finally {
      setSavingRemarks(false);
    }
  };

  const handleOpenDeleteModal = async (loan: Loan) => {
    setSelectedDeleteLoan(loan);
    setDeleteReason('');
    setDeleteError('');
    setDeleteEligibility({ loading: true, eligible: false });
    setDeleteModalOpen(true);

    try {
      if (window.api) {
        const res = await window.api.loans.checkLoanDeletionEligibility(loan.id);
        setDeleteEligibility({
          loading: false,
          eligible: res.eligible,
          code: res.code,
          message: res.message,
        });
      } else {
        setDeleteEligibility({ loading: false, eligible: false, message: 'API not available.' });
      }
    } catch (err: any) {
      setDeleteEligibility({
        loading: false,
        eligible: false,
        message: err?.message || 'Could not verify loan deletion eligibility.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedDeleteLoan || !window.api) return;
    if (!deleteReason.trim()) {
      setDeleteError('Please provide a mandatory reason for deleting this loan.');
      return;
    }

    setDeletingLoan(true);
    setDeleteError('');
    try {
      await window.api.loans.deleteLoan(selectedDeleteLoan.id, deleteReason.trim());
      setDeleteModalOpen(false);
      setActionSuccessMsg(`Loan ${selectedDeleteLoan.id} has been deleted successfully.`);
      setTimeout(() => setActionSuccessMsg(''), 4000);
      fetchLoans();
    } catch (err: any) {
      setDeleteError(err?.message || 'Failed to delete loan.');
    } finally {
      setDeletingLoan(false);
    }
  };

  return (
    <div className="p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Coins className="w-5 h-5 text-amber-500" /> Loan Master Directory
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Complete registry of all active, overdue, partially paid, and settled pledge loans
          </p>
        </div>

        <Button variant="gold" size="sm" icon={<PlusCircle className="w-4 h-4" />} onClick={onNewLoan}>
          New Loan
        </Button>
      </div>

      {/* Success Notification Banner */}
      {actionSuccessMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-4 py-2 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-amber-500"
            placeholder="Search by Loan ID (e.g. LN-2026-000001), Customer name, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Status Filters */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {['ALL', 'ACTIVE', 'PARTIALLY_PAID', 'OVERDUE', 'CLOSED'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Loans Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden text-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase text-[11px]">
                <th className="py-3 px-4">Loan ID</th>
                <th className="py-3 px-4">Borrower Customer</th>
                <th className="py-3 px-4">Loan Date</th>
                <th className="py-3 px-4">Maturity / Due</th>
                <th className="py-3 px-4 text-right">Principal Disbursed</th>
                <th className="py-3 px-4 text-right">Outstanding Due</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Remarks</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Loading loans...
                  </td>
                </tr>
              ) : loans.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No loans found matching the criteria.
                  </td>
                </tr>
              ) : (
                loans.map((loan) => (
                  <tr
                    key={loan.id}
                    onClick={() => onSelectLoan(loan.id)}
                    className="hover:bg-amber-50/30 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">{loan.id}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{loan.customer_name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{loan.customer_phone}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">{formatDate(loan.loan_date)}</td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-700">
                      {formatDate(loan.due_date)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-800">
                      {formatINR(loan.principal_paise)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                      {formatINR(loan.total_due_paise ?? (loan.principal_outstanding_paise + (loan.accrued_interest_paise ?? loan.interest_outstanding_paise) + (loan.other_charges_paise || 0)))}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <Badge status={loan.status} />
                    </td>
                    <td
                      className="py-3 px-4"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (canEditRemarks) handleOpenRemarksModal(loan);
                      }}
                    >
                      {loan.remarks ? (
                        <div
                          className="max-w-[130px] truncate text-[11px] text-slate-700 bg-amber-50 border border-amber-200/80 rounded px-2 py-0.5 inline-flex items-center gap-1 cursor-pointer hover:bg-amber-100/80 transition-colors"
                          title={`Click to edit remarks: ${loan.remarks}`}
                        >
                          <FileText className="w-3 h-3 text-amber-600 shrink-0" />
                          <span className="truncate">{loan.remarks}</span>
                        </div>
                      ) : canEditRemarks ? (
                        <button
                          type="button"
                          className="text-slate-400 hover:text-amber-600 text-[11px] inline-flex items-center gap-1 transition-colors"
                          title="Add loan remarks"
                        >
                          <FileText className="w-3 h-3 text-slate-300" />
                          <span className="italic">Add note</span>
                        </button>
                      ) : (
                        <span className="text-slate-300 text-[11px] italic">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs py-1 px-2.5 h-7"
                          onClick={() => onSelectLoan(loan.id)}
                          title="View Loan Details"
                        >
                          Open Hub &rarr;
                        </Button>
                        {onRecordPayment && loan.status !== 'CLOSED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs py-1 px-2 h-7 text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-300"
                            onClick={() => onRecordPayment(loan.id)}
                            title="Record Repayment"
                          >
                            Repay
                          </Button>
                        )}
                        {canEditRemarks && (
                          <button
                            type="button"
                            className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg border border-transparent hover:border-amber-200 transition-colors"
                            onClick={() => handleOpenRemarksModal(loan)}
                            title="Edit Remarks"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                        )}
                        {canDeleteLoan && (
                          <button
                            type="button"
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-transparent hover:border-rose-200 transition-colors"
                            onClick={() => handleOpenDeleteModal(loan)}
                            title="Delete Loan"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Loan Remarks Modal */}
      <Modal
        isOpen={remarksModalOpen}
        onClose={() => !savingRemarks && setRemarksModalOpen(false)}
        title="Edit Loan Remarks"
      >
        <form onSubmit={handleSaveRemarks} className="space-y-4 text-xs">
          {/* Loan Metadata Card */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Loan ID:</span>
              <span className="font-mono font-bold text-slate-900">{selectedRemarksLoan?.id}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Customer:</span>
              <span className="font-semibold text-slate-900">{selectedRemarksLoan?.customer_name}</span>
            </div>
          </div>

          {selectedRemarksLoan?.remarks && (
            <div>
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                Existing Remarks
              </span>
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-700 italic text-[11px] whitespace-pre-wrap">
                {selectedRemarksLoan.remarks}
              </div>
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Loan Remarks / Internal Notes
            </label>
            <textarea
              rows={4}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-slate-900 focus:outline-none focus:border-amber-500 text-xs"
              placeholder="Enter operational remarks, customer notes, or internal details for this loan..."
              value={remarksText}
              onChange={(e) => setRemarksText(e.target.value)}
              disabled={savingRemarks}
            />
            <p className="text-[10px] text-slate-400 mt-1">
              Remarks are stored against this loan ID and updated in the system audit trail.
            </p>
          </div>

          {remarksError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{remarksError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRemarksModalOpen(false)}
              disabled={savingRemarks}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="gold"
              size="sm"
              disabled={savingRemarks}
            >
              {savingRemarks ? 'Saving...' : 'Save Remarks'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Loan Modal */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => !deletingLoan && setDeleteModalOpen(false)}
        title="Delete Loan?"
      >
        <div className="space-y-4 text-xs">
          {/* Loan Metadata Card */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Loan ID:</span>
              <span className="font-mono font-bold text-slate-900">{selectedDeleteLoan?.id}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Customer:</span>
              <span className="font-semibold text-slate-900">{selectedDeleteLoan?.customer_name}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Loan Amount:</span>
              <span className="font-mono font-bold text-slate-900">
                {selectedDeleteLoan && formatINR(selectedDeleteLoan.principal_paise)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Status:</span>
              {selectedDeleteLoan && <Badge status={selectedDeleteLoan.status} />}
            </div>
          </div>

          {deleteEligibility.loading ? (
            <div className="py-4 text-center text-slate-500">Checking financial safety and deletion eligibility...</div>
          ) : !deleteEligibility.eligible ? (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-1.5 text-rose-900">
              <div className="flex items-center gap-2 font-bold text-rose-800">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>Cannot Delete Loan</span>
              </div>
              <p className="text-[11px] leading-relaxed text-rose-800">
                {deleteEligibility.message}
              </p>
            </div>
          ) : (
            <>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Permanent Record Deletion</div>
                  <div>
                    Are you sure you want to delete this loan? This action will be recorded in the audit trail.
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Reason for Deletion <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-slate-900 focus:outline-none focus:border-amber-500 text-xs"
                  placeholder="Enter mandatory reason (e.g., entered by mistake, customer cancelled before disbursement)..."
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  disabled={deletingLoan}
                />
              </div>
            </>
          )}

          {deleteError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{deleteError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteModalOpen(false)}
              disabled={deletingLoan}
            >
              {deleteEligibility.eligible ? 'Cancel' : 'Close'}
            </Button>
            {deleteEligibility.eligible && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={deletingLoan || !deleteReason.trim()}
              >
                {deletingLoan ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
