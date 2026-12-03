import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Award, Bot, Check, FileCheck, X } from 'lucide-react';
import { apiRequest, formatPHP } from '../../utils/api';
import {
  ScholarshipManagementSection,
  type ScholarshipStudentRow,
} from '../../components/scholarships/ScholarshipManagementSection';
import type {
  ClearanceStatus,
  CourseCode,
  ExamClearance,
  FinanceSummary,
  PaymentAnomalyItem,
  PaymentRecord,
  PromissoryNote,
  ScholarshipBadgeLabel,
  ScholarshipHistoryEntry,
  ScholarshipType,
  SemesterConfig,
  UserAccount,
} from '../../types/portal';

interface StudentLedgerRow {
  studentId: number;
  studentNumber: string;
  studentName: string;
  email: string;
  courseCode: CourseCode;
  yearLevel: string;
  scholarshipType: ScholarshipType;
  scholarshipBadge: ScholarshipBadgeLabel;
  scholarshipStatus: string;
  scholarshipDiscountPct: number;
  scholarshipEffectiveDate: string | null;
  scholarshipRemarks: string;
  isExempt: boolean;
  grossAssessment: number;
  scholarshipDiscount: number;
  netTuition: number;
  totalPaid: number;
  remainingBalance: number;
  overpaymentCredit: number;
  overdueCount: number;
}

interface FinanceDashboardResponse {
  summary: FinanceSummary;
  anomalies: PaymentAnomalyItem[];
  semester: SemesterConfig;
  payments: PaymentRecord[];
  promissoryNotes: PromissoryNote[];
  ledgers: StudentLedgerRow[];
  clearances: ExamClearance[];
  scholarshipHistory: ScholarshipHistoryEntry[];
}

interface FinancePortalPageProps {
  user: UserAccount;
  activeSection: string;
  onOpenAssist: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const OFFICIAL_COURSES: CourseCode[] = ['BSE-ENTREP', 'BSTM', 'BSA', 'BSCRIM', 'BSIS', 'BSAIS'];

const BADGE_CLASSES: Record<ScholarshipType, string> = {
  none: 'border-slate-300 bg-slate-50 text-slate-700',
  half: 'border-blue-300 bg-blue-50 text-[#123D7A]',
  full: 'border-emerald-300 bg-emerald-50 text-emerald-800',
};

export function FinancePortalPage({
  user,
  activeSection,
  onOpenAssist,
  onNotify,
}: FinancePortalPageProps) {
  const [data, setData] = useState<FinanceDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewNotesMap, setReviewNotesMap] = useState<Record<number, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | ScholarshipType>('all');

  const canManageScholarships =
    user.role === 'admin' || user.permissions.includes('scholarships:manage');

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<FinanceDashboardResponse>('/api/finance/dashboard');
      setData(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load finance data.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handlePaymentAction = async (id: number, status: 'Verified' | 'Rejected') => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/finance/payments/${id}`, {
        method: 'PATCH',
        body: { status },
      });
      onNotify('success', res.message);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Payment update failed.');
    }
  };

  const handlePromissoryAction = async (id: number, status: 'Approved' | 'Rejected') => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/finance/promissory/${id}`, {
        method: 'PATCH',
        body: { status, reviewNotes: reviewNotesMap[id] || '' },
      });
      onNotify('success', res.message);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Promissory update failed.');
    }
  };

  const handleClearanceChange = async (id: number, status: ClearanceStatus) => {
    try {
      await apiRequest(`/api/clearance/${id}`, {
        method: 'PATCH',
        body: { status, remarks: `Updated by Finance Office to ${status}` },
      });
      onNotify('success', `Exam clearance updated to ${status}.`);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update exam clearance.');
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const { summary, anomalies, semester, payments, promissoryNotes, ledgers, clearances, scholarshipHistory } = data;
  const filteredLedgers = ledgers.filter((l) => {
    if (ledgerFilter !== 'all' && l.scholarshipType !== ledgerFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      l.studentName.toLowerCase().includes(q) ||
      l.studentNumber.toLowerCase().includes(q) ||
      l.courseCode.toLowerCase().includes(q)
    );
  });

  const scholarshipRows: ScholarshipStudentRow[] = ledgers.map((l) => ({
    id: l.studentId,
    studentNumber: l.studentNumber,
    fullName: l.studentName,
    courseCode: l.courseCode,
    yearLevel: l.yearLevel,
    scholarshipType: l.scholarshipType,
    scholarshipBadge: l.scholarshipBadge,
    scholarshipDiscountPct: l.scholarshipDiscountPct,
    scholarshipEffectiveDate: l.scholarshipEffectiveDate,
    scholarshipRemarks: l.scholarshipRemarks,
    isExempt: l.isExempt,
    grossAssessment: l.grossAssessment,
    scholarshipDiscount: l.scholarshipDiscount,
    netTuition: l.netTuition,
    totalPaid: l.totalPaid,
    remainingBalance: l.remainingBalance,
    overpaymentCredit: l.overpaymentCredit,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Finance &amp; Treasury Operations
          </h1>
          <p className="text-sm text-slate-600">
            {semester.name} · SY {semester.schoolYear} · Verified database ledger
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenAssist}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] transition-colors whitespace-nowrap"
        >
          <Bot className="w-4 h-4" />
          <span>Finance AI Insights</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Verified Collected</div>
          <div className="font-mono text-xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {formatPHP(summary.totalVerifiedCollected)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {summary.totalAssessments} payable assessments
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Outstanding Receivables</div>
          <div className="font-mono text-xl font-semibold text-[#123D7A] mt-1 tabular-nums">
            {formatPHP(summary.totalOutstandingBalance)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Net payable: {formatPHP(summary.totalNetTuition)} · Exempted: {formatPHP(summary.exemptTuitionTotal)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Scholarship Distribution</div>
          <div className="font-mono text-sm font-semibold text-slate-900 mt-1.5 tabular-nums">
            Reg {summary.regularStudentCount} · Half {summary.halfScholarCount} · Full {summary.fullScholarCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Overpayment credits: {formatPHP(summary.totalOverpaymentCredit)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Pending Verifications &amp; Overdue</div>
          <div className="font-mono text-xl font-semibold text-amber-700 mt-1 tabular-nums">
            {summary.pendingPaymentsCount} / {summary.overdueInstallmentsCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Pending: {formatPHP(summary.totalPendingPaymentsAmount)} · Promissory: {summary.pendingPromissoryCount}
          </div>
        </div>
      </div>

      {/* OVERVIEW */}
      {activeSection === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Collection by Payment Channel
            </h2>
            <div className="divide-y divide-slate-100">
              {summary.collectionsByMethod.map((m) => (
                <div key={m.method} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-medium text-slate-900">{m.method}</span>
                    <span className="text-xs text-slate-500 ml-2 font-mono">
                      ({m.count} verified)
                    </span>
                  </div>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatPHP(m.total)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Read-Only Payment Anomaly Scan
              </h2>
            </div>
            {anomalies.length === 0 ? (
              <p className="text-sm text-slate-500">
                No duplicate references, rapid repeat amounts, or assessment mismatches detected.
              </p>
            ) : (
              <div className="space-y-2.5">
                {anomalies.map((a, idx) => (
                  <div key={idx} className="border border-amber-200 bg-amber-50/50 rounded-lg p-3 text-xs space-y-1">
                    <div className="font-semibold text-amber-900">
                      {a.type} · {a.severity} Priority
                    </div>
                    <p className="text-amber-800">{a.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PAYMENT VERIFICATION QUEUE */}
      {activeSection === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Payment Verification Queue
            </h2>
          </div>
          {payments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No student payment submissions found yet. Submitted GCash, Maya, Bank Transfer, and Cash payments will appear here for manual verification.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Student</th>
                    <th className="text-left font-medium px-4 py-2.5">Receipt / Ref</th>
                    <th className="text-left font-medium px-4 py-2.5">Method</th>
                    <th className="text-right font-medium px-4 py-2.5">Amount</th>
                    <th className="text-left font-medium px-4 py-2.5">Status</th>
                    <th className="text-right font-medium px-5 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{p.studentName}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {p.studentNumber} · {p.courseCode}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        <div className="text-slate-900">{p.receiptNumber}</div>
                        <div className="text-slate-500">{p.referenceNumber}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{p.paymentMethod}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                        {formatPHP(p.amount)}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span
                          className={
                            p.status === 'Verified'
                              ? 'text-emerald-700'
                              : p.status === 'Rejected'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {p.status === 'Pending' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePaymentAction(p.id, 'Verified')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Verify</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePaymentAction(p.id, 'Rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {p.verifiedByName ? `By ${p.verifiedByName}` : 'Processed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* STUDENT LEDGERS & EXAM CLEARANCE */}
      {activeSection === 'ledgers' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Student Tuition Ledgers
                </h2>
                <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-xs">
                  {(
                    [
                      { id: 'all', label: 'All Students' },
                      { id: 'none', label: 'Regular Students' },
                      { id: 'half', label: 'Half Scholars' },
                      { id: 'full', label: 'Full Scholars' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLedgerFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                        ledgerFilter === tab.id
                          ? 'bg-white text-[#123D7A] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student ID, name, or course…"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs w-64 focus:outline-none focus:border-[#123D7A]"
              />
            </div>

            {filteredLedgers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No enrolled student records match your filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left font-medium px-5 py-2.5">Student ID</th>
                      <th className="text-left font-medium px-4 py-2.5">Name &amp; Course</th>
                      <th className="text-left font-medium px-4 py-2.5">Classification</th>
                      <th className="text-right font-medium px-4 py-2.5">Gross</th>
                      <th className="text-right font-medium px-4 py-2.5">Discount</th>
                      <th className="text-right font-medium px-4 py-2.5">Net Payable</th>
                      <th className="text-right font-medium px-4 py-2.5">Paid</th>
                      <th className="text-right font-medium px-5 py-2.5">Balance / Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLedgers.map((l) => (
                      <tr key={l.studentId}>
                        <td className="px-5 py-3 font-mono text-xs text-slate-900">
                          {l.studentNumber}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{l.studentName}</div>
                          <div className="text-xs text-slate-500">
                            {l.courseCode} · {l.yearLevel}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block px-2 py-0.5 border rounded text-[11px] font-semibold tracking-wide whitespace-nowrap ${BADGE_CLASSES[l.scholarshipType]}`}
                          >
                            {l.scholarshipBadge}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                          {l.isExempt ? 'Exempt' : formatPHP(l.grossAssessment)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                          {l.isExempt
                            ? '100%'
                            : l.scholarshipDiscount > 0
                              ? `-${formatPHP(l.scholarshipDiscount)}`
                              : '₱0.00'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                          {l.isExempt ? '₱0.00 (Exempt)' : formatPHP(l.netTuition)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                          {formatPHP(l.totalPaid)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold">
                          {l.overpaymentCredit > 0 ? (
                            <span className="text-amber-700">
                              Credit {formatPHP(l.overpaymentCredit)}
                            </span>
                          ) : l.isExempt ? (
                            <span className="text-emerald-700">Exempt</span>
                          ) : (
                            formatPHP(l.remainingBalance)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Examination Clearances
              </h2>
            </div>
            {clearances.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No examination clearance records yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left font-medium px-5 py-2.5">Student</th>
                      <th className="text-left font-medium px-4 py-2.5">Period</th>
                      <th className="text-left font-medium px-4 py-2.5">Remarks</th>
                      <th className="text-right font-medium px-5 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {clearances.map((c) => (
                      <tr key={c.id}>
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">{c.studentName}</div>
                          <div className="font-mono text-xs text-slate-500">
                            {c.studentNumber} · {c.courseCode}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{c.examPeriod}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">{c.remarks}</td>
                        <td className="px-5 py-3 text-right">
                          <select
                            value={c.status}
                            onChange={(e) => handleClearanceChange(c.id, e.target.value as ClearanceStatus)}
                            className="rounded border border-slate-200 px-2.5 py-1 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
                          >
                            <option value="Cleared">Cleared</option>
                            <option value="Pending">Pending</option>
                            <option value="Hold">Hold</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SCHOLARSHIP MANAGEMENT (Finance Officer with 'scholarships:manage' permission) */}
      {activeSection === 'scholarships' && (
        canManageScholarships ? (
          <ScholarshipManagementSection
            students={scholarshipRows}
            history={scholarshipHistory}
            courses={OFFICIAL_COURSES}
            canManage={true}
            onAssigned={loadData}
            onNotify={onNotify}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-center gap-3 text-sm text-slate-600">
            <Award className="w-5 h-5 text-slate-400 shrink-0" />
            <span>
              Your Finance account does not currently have the <code className="font-mono">scholarships:manage</code> permission assigned by the Administrator.
            </span>
          </div>
        )
      )}

      {/* PROMISSORY REVIEWS */}
      {activeSection === 'promissory' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display font-semibold text-base text-slate-900">
            Promissory Note Review Queue
          </h2>
          {promissoryNotes.length === 0 ? (
            <p className="text-sm text-slate-500">No promissory notes submitted yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {promissoryNotes.map((pn) => (
                <div key={pn.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-sm text-slate-900">{pn.studentName}</span>
                      <span className="font-mono text-xs text-slate-500 ml-2">
                        {pn.studentNumber} · {pn.courseCode}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        pn.status === 'Approved'
                          ? 'text-emerald-700'
                          : pn.status === 'Rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {pn.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 font-mono">
                    Reason: {pn.reason} · Amount: {formatPHP(pn.amountCovered)} · Proposed:{' '}
                    {pn.proposedPaymentDate}
                  </div>
                  <p className="text-sm text-slate-700 bg-slate-50 rounded-lg p-3 whitespace-pre-line">
                    {pn.explanation}
                  </p>
                  {pn.status === 'Pending' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Optional review remarks…"
                        value={reviewNotesMap[pn.id] || ''}
                        onChange={(e) =>
                          setReviewNotesMap((prev) => ({ ...prev, [pn.id]: e.target.value }))
                        }
                        className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#123D7A]"
                      />
                      <button
                        type="button"
                        onClick={() => handlePromissoryAction(pn.id, 'Approved')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePromissoryAction(pn.id, 'Rejected')}
                        className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FINANCIAL REPORTS */}
      {activeSection === 'reports' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Course Collection Report ({semester.name})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">Course</th>
                  <th className="text-right font-medium px-4 py-2.5">Enrolled</th>
                  <th className="text-right font-medium px-4 py-2.5">Assessed Payable</th>
                  <th className="text-right font-medium px-4 py-2.5">Verified Collected</th>
                  <th className="text-right font-medium px-5 py-2.5">Receivable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.collectionsByCourse.map((row) => (
                  <tr key={row.courseCode}>
                    <td className="px-5 py-3 font-mono font-medium text-slate-900">
                      {row.courseCode}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{row.students}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatPHP(row.assessed)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatPHP(row.collected)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">
                      {formatPHP(Math.max(0, row.assessed - row.collected))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
