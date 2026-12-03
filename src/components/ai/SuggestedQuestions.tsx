import { ArrowUpRight } from 'lucide-react';
import type { UserRole } from '../../types/portal';

interface SuggestedQuestionsProps {
  role: UserRole;
  onSelect: (question: string) => void;
  disabled?: boolean;
}

const ROLE_PROMPTS: Record<Exclude<UserRole, 'staff'>, string[]> = {
  student: [
    'Explain my tuition balance and remaining installments.',
    'What are my upcoming academic deadlines and exam dates?',
    'Help me write a formal promissory note for a tuition extension.',
    'Explain my Midterm and Finals exam clearance status.',
  ],
  finance: [
    "Summarize today's collections and total verified payments.",
    'Identify overdue student accounts and approaching installment deadlines.',
    'Analyze outstanding tuition receivables across all six courses.',
    'Summarize pending promissory note requests and payment anomalies.',
  ],
  admin: [
    'Summarize current institutional enrollment and collection performance.',
    'Draft a formal academic announcement for upcoming Midterm Examinations.',
    'Summarize recent audit log activity and pending administrative tasks.',
    'Explain the current semester configuration and academic calendar.',
  ],
};

export function SuggestedQuestions({ role, onSelect, disabled }: SuggestedQuestionsProps) {
  if (role === 'staff') return null;
  const prompts = ROLE_PROMPTS[role];

  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-slate-500">Suggested questions</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(prompt)}
            className="group flex items-center justify-between gap-3 text-left px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white hover:border-[#123D7A]/40 hover:bg-slate-50 transition-colors text-xs text-slate-700 disabled:opacity-50"
          >
            <span className="leading-snug">{prompt}</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#123D7A] shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
}
