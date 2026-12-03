import { useMemo, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, History, Search, ShieldAlert } from 'lucide-react';
import { apiRequest, formatPHP } from '../../utils/api';
import type {
  CourseCode,
  ScholarshipBadgeLabel,
  ScholarshipHistoryEntry,
  ScholarshipType,
} from '../../types/portal';

export interface ScholarshipStudentRow {
  id: number;
  studentNumber: string;
  fullName: string;
  courseCode: string;
  yearLevel: string;
  scholarshipType: ScholarshipType;
  scholarshipBadge: ScholarshipBadgeLabel;
  scholarshipDiscountPct: number;
  scholarshipEffectiveDate?: string | null;
  scholarshipRemarks?: string;
  isExempt: boolean;
  grossAssessment: number;
  scholarshipDiscount: number;
  netTuition: number;
  totalPaid: number;
  remainingBalance: number;
  overpaymentCredit: number;
  gwa?: number | null;
  incomeBracket?: string;
  dsaScholarshipStatus?: string;
}

interface ScholarshipManagementSectionProps {
  students: ScholarshipStudentRow[];
  history: ScholarshipHistoryEntry[];
  courses: CourseCode[];
  canManage: boolean;
  onAssigned: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const BADGE_STYLES: Record<ScholarshipType, string> = {
  none: 'border-slate-300 bg-slate-50 text-slate-700',
  half: 'border-blue-300 bg-blue-50 text-[#123D7A]',
  full: 'border-[#17643D]/30 bg-emerald-50 text-[#17643D]',
};

const LABEL_BY_TYPE: Record<ScholarshipType, string> = {
  none: 'REGULAR STUDENT (0% Discount)',
  half: 'HALF SCHOLAR (50% Discount)',
  full: 'FULL SCHOLAR (100% Tuition Exempt)',
};

export function ScholarshipManagementSection({
  students,
  history,
  courses,
  canManage,
  onAssigned,
  onNotify,
}: ScholarshipManagementSectionProps) {
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ScholarshipType>('all');

  const [selectedStudent, setSelectedStudent] = useState<ScholarshipStudentRow | null>(null);
  const [targetType, setTargetType] = useState<ScholarshipType>('none');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (courseFilter !== 'all' && s.courseCode !== courseFilter) return false;
      if (yearFilter !== 'all' && s.yearLevel !== yearFilter) return false;
      if (typeFilter !== 'all' && s.scholarshipType !== typeFilter) return false;
      if (!q) return true;
      return (
        s.studentNumber.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        s.courseCode.toLowerCase().includes(q)
      );
    });
  }, [students, search, courseFilter, yearFilter, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedStudents = filteredStudents.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const openAssignment = (student: ScholarshipStudentRow) => {
    setSelectedStudent(student);
    setTargetType(student.scholarshipType);
    setEffectiveDate(new Date().toISOString().slice(0, 10));
    setRemarks(student.scholarshipRemarks || '');
    setConfirmStep(false);
  };

  const handleAssignSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/scholarships/assign', {
        method: 'POST',
        body: {
          studentId: selectedStudent.id,
          scholarshipType: targetType,
          effectiveDate,
          remarks,
        },
      });
      onNotify('success', res.message);
      setSelectedStudent(null);
      setConfirmStep(false);
      await onAssigned();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to assign scholarship.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewNet =
    targetType === 'full' ? 0 : targetType === 'half' ? 10000 : 20000;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#123D7A]" />
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900">
                Scholarship Classification Directory
              </h2>
              <p className="text-xs text-slate-500">
                Manage Regular Student (0%), Half Scholar (50%), and Full Scholar (100% exempt) classifications.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search ID or student name…"
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-52 focus:outline-none focus:border-[#123D7A]"
              />
            </div>

            <select
              value={courseFilter}
              onChange={(e) => {
                setCourseFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
            >
              <option value="all">All Courses</option>
              {courses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={yearFilter}
              onChange={(e) => {
                setYearFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
            >
              <option value="all">All Years</option>
              <option value="1st Year">1st Year</option>
              <option value="2nd Year">2nd Year</option>
              <option value="3rd Year">3rd Year</option>
              <option value="4th Year">4th Year</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as 'all' | ScholarshipType);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
            >
              <option value="all">All Classifications</option>
              <option value="none">Regular Students</option>
              <option value="half">Half Scholars</option>
              <option value="full">Full Scholars</option>
            </select>
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No students match the selected search or classification filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">Student</th>
                  <th className="text-left font-medium px-4 py-2.5">Classification</th>
                  <th className="text-right font-medium px-4 py-2.5">Gross</th>
                  <th className="text-right font-medium px-4 py-2.5">Discount</th>
                  <th className="text-right font-medium px-4 py-2.5">Net Payable</th>
                  <th className="text-right font-medium px-4 py-2.5">Verified Paid</th>
                  <th className="text-right font-medium px-5 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedStudents.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900">{s.fullName}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {s.studentNumber} · {s.courseCode} · {s.yearLevel}
                        {typeof s.gwa === 'number' ? ` · GWA ${s.gwa.toFixed(2)}` : ''}
                      </div>
                      {s.incomeBracket && (
                        <div className="text-[11px] text-slate-400">
                          Income: {s.incomeBracket}
                          {s.dsaScholarshipStatus ? ` · CSV Status: ${s.dsaScholarshipStatus}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2 py-0.5 border rounded text-[11px] font-semibold tracking-wide whitespace-nowrap ${BADGE_STYLES[s.scholarshipType]}`}
                      >
                        {s.scholarshipBadge}
                      </span>
                      {s.scholarshipEffectiveDate && (
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          Eff. {s.scholarshipEffectiveDate}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                      {s.isExempt ? 'Exempt' : formatPHP(s.grossAssessment)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                      {s.isExempt
                        ? '100%'
                        : s.scholarshipDiscount > 0
                          ? `-${formatPHP(s.scholarshipDiscount)}`
                          : '₱0.00'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {s.isExempt ? '₱0.00 (Exempt)' : formatPHP(s.netTuition)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span className="text-emerald-700">{formatPHP(s.totalPaid)}</span>
                      {s.overpaymentCredit > 0 && (
                        <div className="text-[11px] text-amber-700">
                          Credit: {formatPHP(s.overpaymentCredit)}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => openAssignment(s)}
                          className="px-3 py-1.5 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] whitespace-nowrap"
                        >
                          Assign Classification
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
                <div className="font-mono">
                  Showing {((safePage - 1) * PAGE_SIZE + 1).toLocaleString()}–
                  {Math.min(safePage * PAGE_SIZE, filteredStudents.length).toLocaleString()} of{' '}
                  {filteredStudents.length.toLocaleString()} students
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50"
                  >
                    Previous
                  </button>
                  <span className="font-mono">
                    Page {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scholarship Assignment History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-[#123D7A]" />
          <h2 className="font-display font-semibold text-base text-slate-900">
            Scholarship Assignment &amp; Audit History
          </h2>
        </div>
        {history.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            No scholarship classification changes have been recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">Effective / Date</th>
                  <th className="text-left font-medium px-4 py-2.5">Student</th>
                  <th className="text-left font-medium px-4 py-2.5">Change</th>
                  <th className="text-left font-medium px-4 py-2.5">Assigned By</th>
                  <th className="text-left font-medium px-5 py-2.5">Remarks &amp; Financial Reconciliation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-5 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      <div>{h.effectiveDate}</div>
                      <div className="text-[11px] text-slate-400">{h.createdAt.slice(0, 16)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 text-xs">{h.studentName}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {h.studentNumber} · {h.courseCode}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      <span className="text-slate-500">{h.previousPercentage}%</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="font-semibold text-[#123D7A]">
                        {h.newType === 'full'
                          ? 'FULL (100%)'
                          : h.newType === 'half'
                            ? 'HALF (50%)'
                            : 'REGULAR (0%)'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{h.assignedByName}</td>
                    <td className="px-5 py-3 text-xs text-slate-600 space-y-0.5">
                      {h.remarks && <div className="font-medium text-slate-800">{h.remarks}</div>}
                      <div>{h.reconciliationDetails}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Assign / Confirm Scholarship Classification */}
      {selectedStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleAssignSubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4"
          >
            <div>
              <h3 className="font-display font-bold text-lg text-slate-900">
                Assign Scholarship Classification
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">
                {selectedStudent.fullName} · {selectedStudent.studentNumber} ({selectedStudent.courseCode})
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Scholarship Classification
              </label>
              <select
                value={targetType}
                onChange={(e) => {
                  setTargetType(e.target.value as ScholarshipType);
                  setConfirmStep(false);
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
              >
                <option value="none">{LABEL_BY_TYPE.none}</option>
                <option value="half">{LABEL_BY_TYPE.half}</option>
                <option value="full">{LABEL_BY_TYPE.full}</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Effective Date
                </label>
                <input
                  type="date"
                  required
                  value={effectiveDate}
                  onChange={(e) => {
                    setEffectiveDate(e.target.value);
                    setConfirmStep(false);
                  }}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs">
                <div className="text-slate-500">Projected Semester Payable</div>
                <div className="font-mono font-bold text-[#123D7A] text-sm mt-0.5">
                  {targetType === 'full' ? '₱0.00 (100% Exempt)' : formatPHP(previewNet)}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Remarks / Reference Note
              </label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => {
                  setRemarks(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="e.g. Board Resolution #2026-14 / Academic Excellence Grant"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#123D7A]"
              />
            </div>

            {selectedStudent.totalPaid > previewNet && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  Student already has {formatPHP(selectedStudent.totalPaid)} in verified payments.
                  Historical receipts will be preserved intact and{' '}
                  <strong>{formatPHP(selectedStudent.totalPaid - previewNet)}</strong> will be
                  tracked as overpayment credit for Finance reconciliation.
                </div>
              </div>
            )}

            {confirmStep && (
              <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-[#123D7A]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  Confirm assigning <strong>{LABEL_BY_TYPE[targetType]}</strong> to{' '}
                  <strong>{selectedStudent.fullName}</strong> effective{' '}
                  <span className="font-mono">{effectiveDate}</span>. This immediately updates
                  installments, clearance, and audit history.
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setSelectedStudent(null);
                  setConfirmStep(false);
                }}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] disabled:opacity-50"
              >
                {submitting
                  ? 'Applying…'
                  : confirmStep
                    ? 'Confirm Classification Change'
                    : 'Review & Assign'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
