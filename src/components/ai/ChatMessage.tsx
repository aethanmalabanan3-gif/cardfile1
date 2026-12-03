import { useState } from 'react';
import { Bot, Check, Copy, FileText, Megaphone, User } from 'lucide-react';
import type { AIMessage, UserRole } from '../../types/portal';

interface ChatMessageProps {
  message: AIMessage;
  userRole: UserRole;
  onTransferDraft?: (draftText: string) => void;
}

export function ChatMessage({ message, userRole, onTransferDraft }: ChatMessageProps) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const formattedTime = new Date(message.createdAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="w-8 h-8 rounded-lg bg-[#123D7A] text-white flex items-center justify-center shrink-0 mt-0.5">
          <Bot className="w-4 h-4" />
        </div>
      )}

      <div
        className={`max-w-[85%] sm:max-w-[75%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? 'bg-[#123D7A] text-white'
            : 'bg-white border border-slate-200 text-slate-800'
        }`}
      >
        <div className="whitespace-pre-wrap break-words">{message.content}</div>

        {!isUser && message.sources && message.sources.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <div className="font-medium text-slate-600">Referenced School Sources</div>
            {message.sources.map((src, idx) => (
              <div key={`${src.title}-${idx}`} className="flex items-center gap-1.5">
                <span>{src.title}</span>
                <span aria-hidden="true">·</span>
                <span>{src.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{src.docDate}</span>
              </div>
            ))}
          </div>
        )}

        <div
          className={`mt-2 flex flex-wrap items-center justify-between gap-3 text-[11px] ${
            isUser ? 'text-slate-300' : 'text-slate-400'
          }`}
        >
          <span className="font-mono">{formattedTime}</span>

          {!isUser && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-slate-500 hover:text-[#123D7A] font-medium transition-colors"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              {onTransferDraft && userRole === 'student' && (
                <button
                  type="button"
                  onClick={() => onTransferDraft(message.content)}
                  className="inline-flex items-center gap-1 text-[#123D7A] hover:underline font-medium"
                >
                  <FileText className="w-3 h-3" />
                  <span>Use in Promissory Editor</span>
                </button>
              )}

              {onTransferDraft && userRole === 'admin' && (
                <button
                  type="button"
                  onClick={() => onTransferDraft(message.content)}
                  className="inline-flex items-center gap-1 text-[#123D7A] hover:underline font-medium"
                >
                  <Megaphone className="w-3 h-3" />
                  <span>Use in Announcement Editor</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {isUser && (
        <div className="w-8 h-8 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
          <User className="w-4 h-4" />
        </div>
      )}
    </div>
  );
}
