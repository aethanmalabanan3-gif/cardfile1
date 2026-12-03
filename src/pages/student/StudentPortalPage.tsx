import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  Bell,
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, formatPHP } from '../../utils/api';
import type {
  AcademicEvent,
  Announcement,
  NotificationItem,
  PaymentMethod,
  ScholarshipType,
  StudentFinancialOverview,
  StudentProfile,
} from '../../types/portal';

interface StudentPortalPageProps {
  activeSection: string;
  draftPromissoryText: string | null;
  onConsumeDraft: () => void;
  onOpenAssist: () => void;
  onProfileLoaded?: (profile: StudentProfile) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface StudentDashboardResponse {
  overview: StudentFinancialOverview;
  events: AcademicEvent[];
  announcements: Announcement[];
  notifications: NotificationItem[];
}

const BADGE_CLASSES: Record<ScholarshipType, string> = {
  none: 'border-slate-300 bg-slate-100 text-slate-700',
  half: 'border-blue-300 bg-blue-50 text-[#123D7A]',
  full: 'border-emerald-300 bg-emerald-50 text-emerald-800',
};

export function StudentPortalPage({
  activeSection,
  draftPromissoryText,
  onConsumeDraft,
  onOpenAssist,
  onProfileLoaded,
  onNotify,
}: StudentPortalPageProps) {
  const [data, setData] = useState<StudentDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [submittingPromissory, setSubmittingPromissory] = useState(false);

  // Payment form state
  const [amount, setAmount] = useState('5000');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('GCash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');

  // Promissory note form state
  const [reason, setReason] = useState('');
  const [explanation, setExplanation] = useState('');
  const [proposedDate, setProposedDate] = useState('2026-10-25');
  const [amountCovered, setAmountCovered] = useState('2500');

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<StudentDashboardResponse>('/api/student/dashboard');
      setData(res);
      onProfileLoaded?.(res.overview.profile);
      if (res.overview.nextInstallment) {
        const dueRem = Math.max(
          0,
          res.overview.nextInstallment.amountDue - res.overview.nextInstallment.amountPaid,
        );
        if (dueRem > 0) {
          setAmount(String(dueRem));
          setAmountCovered(String(dueRem));
        }
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load student portal.');
    } finally {
      setLoading(false);
    }
  }, [onNotify, onProfileLoaded]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (draftPromissoryText) {
      setExplanation(draftPromissoryText);
      if (!reason) setReason('Tuition Installment Extension Request');
      onConsumeDraft();
      onNotify('info', 'AI draft loaded into the Promissory Note editor for your review.');
    }
  }, [draftPromissoryText, reason, onConsumeDraft, onNotify]);

  const handleSubmitPayment = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingPayment(true);
    try {
      const res = await apiRequest<{ message: string; receiptNumber: string }>('/api/student/payments', {
        method: 'POST',
        body: {
          amount: Number(amount),
          paymentMethod,
          referenceNumber,
          notes: paymentNotes,
        },
      });
      onNotify('success', `${res.message} (${res.receiptNumber})`);
      setReferenceNumber('');
      setPaymentNotes('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to submit payment.');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleSubmitPromissory = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingPromissory(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/student/promissory', {
        method: 'POST',
        body: {
          reason,
          explanation,
          proposedPaymentDate: proposedDate,
          amountCovered: Number(amountCovered),
        },
      });
      onNotify('success', res.message);
      setReason('');
      setExplanation('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to submit promissory note.');
    } finally {
      setSubmittingPromissory(false);
    }
  };

  const handleMarkRead = async (id: number) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await loadData();
    } catch {
      // Ignore silent read update errors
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

  const { overview, events, announcements, notifications } = data;
  const { profile, semester, assessment, installments, payments, promissoryNotes, clearances } = overview;
  const isFullScholar = overview.isExempt || overview.scholarshipType === 'full';
  const isHalfScholar = overview.scholarshipType === 'half';

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
              {profile.fullName}
            </h1>
            <span
              className={`inline-block px-2.5 py-0.5 border rounded text-[11px] font-bold tracking-wider uppercase ${BADGE_CLASSES[overview.scholarshipType]}`}
            >
              {overview.scholarshipBadge}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
            <span className="font-mono font-medium text-slate-800">{profile.studentNumber}</span>
            <span aria-hidden="true">·</span>
            <span>
              {profile.courseCode} ({profile.courseName})
            </span>
            <span aria-hidden="true">·</span>
            <span>{profile.yearLevel}</span>
            <span aria-hidden="true">·</span>
            <span>
              {semester.name} · SY {semester.schoolYear}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenAssist}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] transition-colors whitespace-nowrap"
        >
          <Bot className="w-4 h-4" />
          <span>Ask CARDMRI Assist</span>
        </button>
      </div>

      {/* FULL SCHOLAR EXEMPTION NOTICE vs STANDARD/HALF KPI STRIP */}
      {isFullScholar ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 bg-emerald-50/70 border border-[#17643D]/25 rounded-xl p-5 flex items-start gap-4">
            <div className="w-10 h-10 rounded-lg bg-[#17643D] text-white flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#17643D]">
                100% Tuition Exemption Active · FULL SCHOLAR
              </div>
              <p className="text-sm font-medium text-slate-900 leading-relaxed">
                {overview.exemptionNotice}
              </p>
              <div className="text-xs text-slate-600 pt-1">
                {overview.scholarshipAssignment?.effectiveDate && (
                  <span>
                    Effective Date:{' '}
                    <span className="font-mono">{overview.scholarshipAssignment.effectiveDate}</span>
                    {' · '}
                  </span>
                )}
                <span>All semester tuition assessments and installment schedules are waived.</span>
              </div>
              {overview.overpaymentCredit > 0 && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5 mt-2">
                  Previous verified payments totaling{' '}
                  <strong className="font-mono">{formatPHP(overview.overpaymentCredit)}</strong> remain
                  recorded as an overpayment credit with the Finance Office.
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500 font-medium">Exam Clearance</span>
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="mt-2 space-y-1.5 text-xs">
              {clearances.map((c) => (
                <div key={c.id} className="flex items-center justify-between">
                  <span className="text-slate-700 font-medium">{c.examPeriod}</span>
                  <span
                    className={`font-semibold ${
                      c.status === 'Cleared'
                        ? 'text-emerald-700'
                        : c.status === 'Hold'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
            <div className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-100">
              {semester.name} · Week {semester.currentWeek}
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            isHalfScholar ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
          } gap-4`}
        >
          {isHalfScholar && (
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Original Assessment</div>
              <div className="font-mono text-lg font-semibold text-slate-700 mt-1 tabular-nums">
                {formatPHP(overview.grossAssessment)}
              </div>
              <div className="text-[11px] text-emerald-700 font-medium mt-1">
                50% Scholarship: -{formatPHP(overview.scholarshipDiscount)}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">
              {isHalfScholar ? 'Final Net Assessment' : 'Net Semester Tuition'}
            </div>
            <div className="font-mono text-xl font-semibold text-slate-900 mt-1 tabular-nums">
              {formatPHP(overview.netPayable)}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {semester.name} · Week {semester.currentWeek}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Amount Paid (Verified)</div>
            <div className="font-mono text-xl font-semibold text-emerald-700 mt-1 tabular-nums">
              {formatPHP(overview.totalVerifiedPaid)}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Pending verification: {formatPHP(overview.totalPendingPayments)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Remaining Balance</div>
            <div className="font-mono text-xl font-semibold text-[#123D7A] mt-1 tabular-nums">
              {formatPHP(overview.remainingBalance)}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {overview.overpaymentCredit > 0
                ? `Overpayment credit: ${formatPHP(overview.overpaymentCredit)}`
                : overview.nextInstallment
                  ? `Next due: ${overview.nextInstallment.dueDate}`
                  : 'All installments settled'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Exam Clearance</div>
            <div className="mt-1 space-y-1 text-xs">
              {clearances.map((c) => (
                <div key={c.id} className="flex items-center justify-between">
                  <span className="text-slate-600">{c.examPeriod}</span>
                  <span
                    className={`font-medium ${
                      c.status === 'Cleared'
                        ? 'text-emerald-700'
                        : c.status === 'Hold'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* BLOCK DIRECT ACCESS TO TUITION / PROMISSORY SECTIONS FOR FULL SCHOLARS */}
      {isFullScholar && (activeSection === 'tuition' || activeSection === 'promissory') && (
        <div className="bg-white border border-emerald-200 rounded-xl p-6 space-y-2">
          <h2 className="font-display font-semibold text-base text-slate-900">
            Section Hidden — Full Scholarship Exemption
          </h2>
          <p className="text-sm text-slate-600">
            {overview.exemptionNotice} Tuition payment, installment schedules, and promissory note forms are not applicable to Full Scholar accounts.
          </p>
        </div>
      )}

      {/* SECTION: OVERVIEW */}
      {activeSection === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {/* Installment Schedule Summary (Hidden for Full Scholars) */}
            {!isFullScholar && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display font-semibold text-base text-slate-900">
                    Semester Installment Schedule
                  </h2>
                  <span className="text-xs text-slate-500">
                    {isHalfScholar ? '50% Half Scholar Plan' : 'Standard 4-Term Plan'} ·{' '}
                    {semester.schoolYear}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-5 py-2.5">Term</th>
                        <th className="text-left font-medium px-4 py-2.5">Due Date</th>
                        <th className="text-right font-medium px-4 py-2.5">Amount Due</th>
                        <th className="text-right font-medium px-4 py-2.5">Paid</th>
                        <th className="text-right font-medium px-5 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {installments.map((inst) => (
                        <tr key={inst.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 text-slate-800">{inst.label}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600">{inst.dueDate}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatPHP(inst.amountDue)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                            {formatPHP(inst.amountPaid)}
                          </td>
                          <td className="px-5 py-3 text-right text-xs font-medium">
                            <span
                              className={
                                inst.status === 'Paid'
                                  ? 'text-emerald-700'
                                  : inst.status === 'Overdue'
                                    ? 'text-red-700'
                                    : inst.status === 'Partial'
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                              }
                            >
                              {inst.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Announcements */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h2 className="font-display font-semibold text-base text-slate-900">
                Official Announcements
              </h2>
              {announcements.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No institutional announcements published yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {announcements.map((a) => (
                    <div key={a.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">{a.title}</h3>
                        <span className="text-xs text-slate-400 font-mono">
                          {a.publishedAt.slice(0, 10)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {a.category} · Posted by {a.createdByName || 'Administration'}
                      </div>
                      <p className="text-sm text-slate-700 whitespace-pre-line pt-1">{a.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            {/* Notifications */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#123D7A]" />
                  <h2 className="font-display font-semibold text-base text-slate-900">
                    Notifications
                  </h2>
                </div>
                <span className="font-mono text-xs text-slate-500">
                  {notifications.filter((n) => !n.isRead).length} unread
                </span>
              </div>

              {notifications.length === 0 ? (
                <p className="text-sm text-slate-500">You have no notifications yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {notifications.map((n) => (
                    <div key={n.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className={`text-xs font-semibold ${n.isRead ? 'text-slate-600' : 'text-slate-900'}`}>
                          {n.title}
                        </div>
                        <p className="text-xs text-slate-600">{n.message}</p>
                      </div>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => handleMarkRead(n.id)}
                          className="text-[11px] font-medium text-[#123D7A] hover:underline shrink-0"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Upcoming Academic Calendar */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#123D7A]" />
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Upcoming Dates
                </h2>
              </div>
              <div className="divide-y divide-slate-100">
                {events.map((ev) => (
                  <div key={ev.id} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900">{ev.title}</span>
                      <span className="font-mono text-xs text-slate-500">{ev.eventDate}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {ev.category} · {ev.description}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: TUITION & PAYMENTS (Non-Full-Scholar Only) */}
      {!isFullScholar && activeSection === 'tuition' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Submit Tuition Payment
              </h2>
            </div>

            <form onSubmit={handleSubmitPayment} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Payment Channel
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
                >
                  <option value="GCash">GCash</option>
                  <option value="Maya">Maya</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash (Registrar / Cashier)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Amount (PHP)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reference / Transaction Number
                </label>
                <input
                  type="text"
                  required={paymentMethod !== 'Cash'}
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder={paymentMethod === 'Cash' ? 'Optional for cash counter' : 'e.g. GCASH-92837461'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="e.g. Payment for Midterm Installment"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <button
                type="submit"
                disabled={submittingPayment}
                className="w-full py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50 transition-colors"
              >
                {submittingPayment ? 'Submitting Payment…' : 'Submit Payment for Verification'}
              </button>
            </form>

            {assessment && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-700">Assessment Breakdown</div>
                {assessment.breakdown.map((b) => (
                  <div key={b.label} className="flex justify-between text-xs text-slate-600">
                    <span>{b.label}</span>
                    <span className="font-mono tabular-nums">{formatPHP(b.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between text-xs font-medium text-slate-700 pt-1 border-t border-slate-100">
                  <span>Original Assessment</span>
                  <span className="font-mono tabular-nums">{formatPHP(assessment.baseTuition)}</span>
                </div>
                {assessment.scholarshipDiscount > 0 && (
                  <div className="flex justify-between text-xs text-emerald-700">
                    <span>Half Scholarship Discount ({profile.scholarshipDiscountPct}%)</span>
                    <span className="font-mono tabular-nums">
                      -{formatPHP(assessment.scholarshipDiscount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-semibold text-slate-900 pt-2 border-t border-slate-100">
                  <span>Net Payable Tuition</span>
                  <span className="font-mono tabular-nums">{formatPHP(assessment.netTuition)}</span>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Payment History &amp; Receipts
                </h2>
              </div>
              {payments.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">
                  No payments submitted yet. Use the payment form to record GCash, Maya, Bank Transfer, or Cash payments.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-5 py-2.5">Receipt</th>
                        <th className="text-left font-medium px-4 py-2.5">Channel</th>
                        <th className="text-left font-medium px-4 py-2.5">Reference</th>
                        <th className="text-right font-medium px-4 py-2.5">Amount</th>
                        <th className="text-right font-medium px-5 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-5 py-3 font-mono text-xs text-slate-900">
                            {p.receiptNumber}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{p.paymentMethod}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-500">
                            {p.referenceNumber}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatPHP(p.amount)}
                          </td>
                          <td className="px-5 py-3 text-right text-xs font-medium">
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
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION: PROMISSORY NOTES (Non-Full-Scholar Only) */}
      {!isFullScholar && activeSection === 'promissory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#123D7A]" />
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Submit Promissory Note
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenAssist}
                className="text-xs font-medium text-[#123D7A] hover:underline"
              >
                Draft with CARDMRI Assist
              </button>
            </div>

            <form onSubmit={handleSubmitPromissory} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reason</label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Family remittance delay / Medical emergency"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Proposed Payment Date
                  </label>
                  <input
                    type="date"
                    required
                    value={proposedDate}
                    onChange={(e) => setProposedDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Amount Covered (PHP)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={amountCovered}
                    onChange={(e) => setAmountCovered(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Formal Explanation
                </label>
                <textarea
                  rows={6}
                  required
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Explain why an installment extension is needed and confirm your proposed payment date…"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <button
                type="submit"
                disabled={submittingPromissory}
                className="w-full py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50 transition-colors"
              >
                {submittingPromissory ? 'Submitting Request…' : 'Submit Promissory Note'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Submitted Promissory Notes
            </h2>
            {promissoryNotes.length === 0 ? (
              <p className="text-sm text-slate-500">No promissory notes submitted yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {promissoryNotes.map((pn) => (
                  <div key={pn.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{pn.reason}</span>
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
                    <div className="text-xs text-slate-500 font-mono">
                      {formatPHP(pn.amountCovered)} · Proposed: {pn.proposedPaymentDate}
                    </div>
                    <p className="text-xs text-slate-700 whitespace-pre-line">{pn.explanation}</p>
                    {pn.reviewNotes && (
                      <div className="text-xs text-slate-600 bg-slate-50 rounded p-2">
                        Finance Review: {pn.reviewNotes}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION: EXAM CLEARANCE & CALENDAR */}
      {activeSection === 'clearance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Examination Clearance Status
              </h2>
            </div>

            <div className="space-y-3">
              {clearances.map((c) => (
                <div key={c.id} className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm text-slate-900">
                      {c.examPeriod} Examinations
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        c.status === 'Cleared'
                          ? 'text-emerald-700'
                          : c.status === 'Hold'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {c.status === 'Cleared' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      <span>{c.status}</span>
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    Schedule:{' '}
                    {c.examPeriod === 'Midterm'
                      ? `${semester.midtermStart} to ${semester.midtermEnd}`
                      : `${semester.finalsStart} to ${semester.finalsEnd}`}
                  </div>
                  <p className="text-xs text-slate-600">{c.remarks}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Academic Calendar ({semester.name})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {events.map((ev) => (
                <div key={ev.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">{ev.title}</span>
                    <span className="font-mono text-xs text-slate-600">{ev.eventDate}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {ev.category} · {ev.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
