import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  Download,
  Coins,
  Users,
  Gem,
  Receipt,
  Calendar,
  Filter,
  RotateCcw,
  RefreshCw,
  FileText,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  FileSpreadsheet,
} from 'lucide-react';
import {
  DatePreset,
  DateFilter,
  ReportType,
  ReportDataResult,
} from '../types';
import { Button } from '../components/common/Button';
import {
  getDateRangePreset,
  validateDateRange,
  formatReportingPeriod,
  formatISODateToDisplay,
} from '../utils/dateRange';

const PRESET_OPTIONS: { id: DatePreset; label: string }[] = [
  { id: 'TODAY', label: 'Today' },
  { id: 'YESTERDAY', label: 'Yesterday' },
  { id: 'LAST_7_DAYS', label: 'Last 7 Days' },
  { id: 'LAST_30_DAYS', label: 'Last 30 Days' },
  { id: 'THIS_MONTH', label: 'This Month' },
  { id: 'PREVIOUS_MONTH', label: 'Previous Month' },
  { id: 'THIS_QUARTER', label: 'This Quarter' },
  { id: 'PREVIOUS_QUARTER', label: 'Previous Quarter' },
  { id: 'THIS_FINANCIAL_YEAR', label: 'This Financial Year' },
  { id: 'PREVIOUS_FINANCIAL_YEAR', label: 'Previous Financial Year' },
  { id: 'CUSTOM', label: 'Custom Range' },
  { id: 'ALL_TIME', label: 'All Time' },
];

interface ReportTabConfig {
  id: ReportType;
  label: string;
  category: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

const REPORT_TABS: ReportTabConfig[] = [
  {
    id: 'LOANS',
    label: 'Loan Master Register',
    category: 'Loan Reports',
    icon: Coins,
    description: 'Complete breakdown of loans, principal amounts, interest rates, status, and outstanding balances.',
  },
  {
    id: 'NEW_LOANS',
    label: 'New Loans Disbursed',
    category: 'Loan Reports',
    icon: TrendingUp,
    description: 'Loans created and disbursed during the selected period according to actual loan business date.',
  },
  {
    id: 'CLOSED_LOANS',
    label: 'Closed Loans',
    category: 'Loan Reports',
    icon: CheckCircle2,
    description: 'Settled and closed loan accounts with settled principal and closure dates.',
  },
  {
    id: 'OVERDUE_LOANS',
    label: 'Overdue Loans',
    category: 'Loan Reports',
    icon: AlertTriangle,
    description: 'Loans currently overdue as of reporting period end date with accrued overdue interest.',
  },
  {
    id: 'PAYMENTS',
    label: 'Repayment Collections',
    category: 'Repayments',
    icon: Receipt,
    description: 'Every payment receipt, interest allocated, principal cleared, fees, and payment modes.',
  },
  {
    id: 'COLLATERAL',
    label: 'Collateral & Bullion',
    category: 'Collateral',
    icon: Gem,
    description: 'Itemized inventory of pledged ornaments, purity, gross/net weights, and valuations in the period.',
  },
  {
    id: 'CUSTOMERS',
    label: 'Borrower Directory',
    category: 'Customers',
    icon: Users,
    description: 'Customer KYC directory, masked Aadhaar last 4, mobile phone numbers, and loan activity.',
  },
  {
    id: 'FINANCIAL',
    label: 'Cash Flow & Ledger',
    category: 'Financial',
    icon: BarChart3,
    description: 'Total disbursements, repayments, net cash flow, and chronological ledger movements.',
  },
  {
    id: 'AUDIT',
    label: 'Audit Trail',
    category: 'Audit & Ops',
    icon: FileText,
    description: 'Immutable log of user logins, operations, rates, settings, and administrative actions.',
  },
  {
    id: 'DAILY_CLOSING',
    label: 'Daily Business Closings',
    category: 'Audit & Ops',
    icon: Calendar,
    description: 'Official day-end cash register summaries and historical net cash flow balance reports.',
  },
];

export const ReportsView: React.FC = () => {
  // Date Filter State
  const defaultPreset: DatePreset = 'THIS_MONTH';
  const initialPresetRange = getDateRangePreset(defaultPreset);

  const [preset, setPreset] = useState<DatePreset>(defaultPreset);
  const [fromDate, setFromDate] = useState<string>(initialPresetRange.fromDate);
  const [toDate, setToDate] = useState<string>(initialPresetRange.toDate);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Active Report Tab
  const [activeReport, setActiveReport] = useState<ReportType>('LOANS');

  // Currently applied filter (used for fetching and exporting)
  const [appliedFilter, setAppliedFilter] = useState<DateFilter>({
    preset: defaultPreset,
    fromDate: initialPresetRange.fromDate,
    toDate: initialPresetRange.toDate,
  });

  // Report Data
  const [reportData, setReportData] = useState<ReportDataResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [exportingCsv, setExportingCsv] = useState<boolean>(false);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  // Load report data from Electron IPC or fallback
  const fetchReport = async (type: ReportType, filterToApply: DateFilter) => {
    setLoading(true);
    setValidationError(null);

    const val = validateDateRange(filterToApply.fromDate, filterToApply.toDate);
    if (!val.isValid) {
      setValidationError(val.error || 'Invalid date range.');
      setLoading(false);
      return;
    }

    try {
      if (window.api && (window.api.reports as any).getReportData) {
        const res = await (window.api.reports as any).getReportData(type, filterToApply);
        setReportData(res);
      }
    } catch (err: any) {
      console.error('Failed to load report data:', err);
      setValidationError(err?.message || 'Error generating report.');
    } finally {
      setLoading(false);
    }
  };

  // Initial load and whenever active report tab changes
  useEffect(() => {
    fetchReport(activeReport, appliedFilter);
  }, [activeReport]);

  // Handle Preset Dropdown Selection
  const handlePresetChange = (newPreset: DatePreset) => {
    setPreset(newPreset);
    setValidationError(null);

    if (newPreset === 'ALL_TIME') {
      setFromDate('');
      setToDate('');
      const newFilter: DateFilter = { preset: 'ALL_TIME', fromDate: '', toDate: '' };
      setAppliedFilter(newFilter);
      fetchReport(activeReport, newFilter);
    } else if (newPreset === 'CUSTOM') {
      // Keep current from/to dates
    } else {
      const dates = getDateRangePreset(newPreset);
      setFromDate(dates.fromDate);
      setToDate(dates.toDate);
      const newFilter: DateFilter = { preset: newPreset, fromDate: dates.fromDate, toDate: dates.toDate };
      setAppliedFilter(newFilter);
      fetchReport(activeReport, newFilter);
    }
  };

  // Handle manual From Date change
  const handleFromDateChange = (val: string) => {
    setFromDate(val);
    setPreset('CUSTOM');
    if (val && toDate && val > toDate) {
      setValidationError('From Date cannot be later than To Date.');
    } else {
      setValidationError(null);
    }
  };

  // Handle manual To Date change
  const handleToDateChange = (val: string) => {
    setToDate(val);
    setPreset('CUSTOM');
    if (fromDate && val && fromDate > val) {
      setValidationError('From Date cannot be later than To Date.');
    } else {
      setValidationError(null);
    }
  };

  // Apply Filters Click
  const handleApplyFilters = () => {
    const val = validateDateRange(fromDate, toDate);
    if (!val.isValid) {
      setValidationError(val.error || 'From Date cannot be later than To Date.');
      return;
    }
    setValidationError(null);
    const newFilter: DateFilter = { preset, fromDate, toDate };
    setAppliedFilter(newFilter);
    fetchReport(activeReport, newFilter);
  };

  // Reset Click
  const handleReset = () => {
    const resetRange = getDateRangePreset('THIS_MONTH');
    setPreset('THIS_MONTH');
    setFromDate(resetRange.fromDate);
    setToDate(resetRange.toDate);
    setValidationError(null);

    const newFilter: DateFilter = {
      preset: 'THIS_MONTH',
      fromDate: resetRange.fromDate,
      toDate: resetRange.toDate,
    };
    setAppliedFilter(newFilter);
    fetchReport(activeReport, newFilter);
  };

  // Export CSV
  const handleExportCSV = async () => {
    const val = validateDateRange(appliedFilter.fromDate, appliedFilter.toDate);
    if (!val.isValid) {
      alert(val.error || 'Cannot export report: From Date cannot be later than To Date.');
      return;
    }

    setExportingCsv(true);
    try {
      if (window.api) {
        const csvContent = await window.api.reports.exportReportToCSV(activeReport, appliedFilter);
        const dateStamp = appliedFilter.fromDate && appliedFilter.toDate
          ? `${appliedFilter.fromDate}_to_${appliedFilter.toDate}`
          : 'all_time';
        const filename = `${activeReport.toLowerCase()}_report_${dateStamp}.csv`;

        const savedPath = await window.api.system.saveFile(csvContent, filename, [
          { name: 'CSV Spreadsheet', extensions: ['csv'] },
        ]);

        if (savedPath) {
          alert(`Report exported successfully to:\n${savedPath}`);
        }
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to export CSV report');
    } finally {
      setExportingCsv(false);
    }
  };

  // Download PDF
  const handleDownloadPDF = async () => {
    const val = validateDateRange(appliedFilter.fromDate, appliedFilter.toDate);
    if (!val.isValid) {
      alert(val.error || 'Cannot download PDF: From Date cannot be later than To Date.');
      return;
    }

    setExportingPdf(true);
    try {
      if (window.api && (window.api.reports as any).exportReportToPDF) {
        const res = await (window.api.reports as any).exportReportToPDF(activeReport, appliedFilter);
        if (res && res.filePath) {
          alert(`PDF report saved successfully to:\n${res.filePath}`);
        }
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to generate PDF report');
    } finally {
      setExportingPdf(false);
    }
  };

  const currentPeriodDisplay = formatReportingPeriod(appliedFilter.fromDate, appliedFilter.toDate);

  return (
    <div className="p-8 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-amber-500" /> Reports & Analytics Center
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Generate period-specific audit reports, view live metrics summaries, and export filtered data to PDF & Excel CSV
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            icon={<FileSpreadsheet className="w-4 h-4 text-emerald-600" />}
            isLoading={exportingCsv}
            disabled={!!validationError}
            onClick={handleExportCSV}
          >
            Export CSV
          </Button>
          <Button
            size="sm"
            variant="gold"
            icon={<Download className="w-4 h-4" />}
            isLoading={exportingPdf}
            disabled={!!validationError}
            onClick={handleDownloadPDF}
          >
            Download PDF
          </Button>
        </div>
      </div>

      {/* 1. Report Period Filter Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-500" />
            <span className="text-sm font-bold text-slate-900">Report Period</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-medium">
              {currentPeriodDisplay}
            </span>
          </div>

          <div className="text-xs text-slate-500">
            Selected dates are strictly enforced in both preview and downloaded files
          </div>
        </div>

        {/* Filter Controls Row */}
        <div className="flex flex-wrap items-end gap-3 text-xs">
          {/* Preset Select */}
          <div className="flex flex-col gap-1 min-w-[170px]">
            <label className="text-[11px] font-semibold text-slate-600 uppercase">Range Preset</label>
            <select
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value as DatePreset)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              {PRESET_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* From Date Picker */}
          <div className="flex flex-col gap-1 min-w-[160px]">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold text-slate-600 uppercase">From Date</label>
              {fromDate && (
                <span className="text-[10px] font-mono text-amber-700 font-semibold">
                  [{formatISODateToDisplay(fromDate)}]
                </span>
              )}
            </div>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => handleFromDateChange(e.target.value)}
              disabled={preset === 'ALL_TIME'}
              className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
            />
          </div>

          {/* To Date Picker */}
          <div className="flex flex-col gap-1 min-w-[160px]">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold text-slate-600 uppercase">To Date</label>
              {toDate && (
                <span className="text-[10px] font-mono text-amber-700 font-semibold">
                  [{formatISODateToDisplay(toDate)}]
                </span>
              )}
            </div>
            <input
              type="date"
              value={toDate}
              onChange={(e) => handleToDateChange(e.target.value)}
              disabled={preset === 'ALL_TIME'}
              className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
            />
          </div>

          {/* Filter Action Buttons */}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              icon={<Filter className="w-3.5 h-3.5" />}
              onClick={handleApplyFilters}
              disabled={!!validationError}
            >
              Apply Filters
            </Button>
            <Button
              size="sm"
              variant="outline"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={handleReset}
            >
              Reset
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => fetchReport(activeReport, appliedFilter)}
              disabled={!!validationError || loading}
            >
              Generate Report
            </Button>
          </div>
        </div>

        {/* Validation Error Banner */}
        {validationError && (
          <div className="flex items-center gap-2 text-xs bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg font-medium">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 text-red-500" />
            <span>{validationError}</span>
          </div>
        )}
      </div>

      {/* 2. Report Type Selector Tabs */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs scrollbar-thin">
          {REPORT_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeReport === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveReport(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-all border ${
                  isActive
                    ? 'bg-amber-500 text-white font-bold border-amber-600 shadow-sm'
                    : 'bg-white text-slate-700 hover:bg-slate-100 border-slate-200'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Filtered Summary Metrics Section */}
      {reportData && reportData.summary && reportData.summary.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Filtered Summary Metrics ({currentPeriodDisplay})
            </span>
            <span className="text-[11px] text-slate-400 font-mono">
              Generated: {reportData.generatedAt}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {reportData.summary.map((metric, idx) => (
              <div
                key={idx}
                className={`p-3.5 rounded-xl border transition-all ${
                  metric.highlight
                    ? 'bg-amber-50/70 border-amber-300 shadow-xs'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div
                  className={`text-[10px] font-semibold uppercase tracking-wider ${
                    metric.highlight ? 'text-amber-800' : 'text-slate-500'
                  }`}
                >
                  {metric.label}
                </div>
                <div
                  className={`text-base font-bold font-mono mt-1 ${
                    metric.highlight ? 'text-amber-900' : 'text-slate-900'
                  }`}
                >
                  {metric.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Report Preview Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden text-xs">
        {/* Table Header Bar */}
        <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              {reportData?.title || 'Report Records Preview'}
            </h2>
            <p className="text-[11px] text-slate-500">
              Reporting Period: <strong className="text-slate-700">{currentPeriodDisplay}</strong>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-mono">
              Total Matches: <strong className="text-slate-900">{reportData?.totalCount || 0}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                isLoading={exportingCsv}
                disabled={!!validationError}
                onClick={handleExportCSV}
              >
                CSV
              </Button>
              <Button
                size="sm"
                variant="gold"
                icon={<Download className="w-3.5 h-3.5" />}
                isLoading={exportingPdf}
                disabled={!!validationError}
                onClick={handleDownloadPDF}
              >
                PDF
              </Button>
            </div>
          </div>
        </div>

        {/* Table Viewport */}
        <div className="overflow-x-auto max-h-[550px] scrollbar-thin">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-100/95 backdrop-blur-xs z-10">
              <tr className="border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px]">
                {reportData?.headers.map((h, i) => (
                  <th key={i} className="py-2.5 px-3 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={reportData?.headers.length || 6}
                    className="py-12 text-center text-slate-400"
                  >
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-6 h-6 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                      <span>Loading report data for {currentPeriodDisplay}...</span>
                    </div>
                  </td>
                </tr>
              ) : !reportData || reportData.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={reportData?.headers.length || 6}
                    className="py-12 text-center text-slate-500"
                  >
                    <div className="flex flex-col items-center gap-1.5">
                      <AlertTriangle className="w-6 h-6 text-amber-500" />
                      <span className="font-semibold text-slate-700">
                        No records found for {currentPeriodDisplay}.
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Try expanding the date range or selecting another preset above.
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                reportData.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/80 transition-colors">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`py-2 px-3 whitespace-nowrap ${
                          typeof cell === 'number' || /^[0-9₹\.,\-\/]+$/.test(String(cell))
                            ? 'font-mono text-slate-800'
                            : 'text-slate-700'
                        }`}
                      >
                        {cell ?? '-'}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
