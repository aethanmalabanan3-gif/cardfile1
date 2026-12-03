import { type KeyboardEvent } from 'react';
import { SendHorizontal } from 'lucide-react';

interface ChatInputProps {
  value: string;
  onChange: (next: string) => void;
  onSend: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

const MAX_CHARS = 2000;

export function ChatInput({ value, onChange, onSend, disabled, placeholder }: ChatInputProps) {
  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="border-t border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex items-end gap-2.5">
        <textarea
          rows={2}
          maxLength={MAX_CHARS}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder || 'Ask CARDMRI Assist a question… (Press Enter to send)'}
          className="flex-1 resize-none rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#123D7A] disabled:bg-slate-50"
        />
        <button
          type="button"
          onClick={submit}
          disabled={disabled || !value.trim()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 h-[42px]"
        >
          <span>Send</span>
          <SendHorizontal className="w-4 h-4" />
        </button>
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
        <span>Enter to send · Shift+Enter for new line</span>
        <span className="font-mono">
          {value.length}/{MAX_CHARS}
        </span>
      </div>
    </div>
  );
}
