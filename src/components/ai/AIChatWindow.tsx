import { useEffect, useRef } from 'react';
import { AlertCircle, Bot, Loader2, RotateCcw, Trash2, Plus } from 'lucide-react';
import type { AIMessage, UserAccount } from '../../types/portal';
import { ChatMessage } from './ChatMessage';
import { ChatInput } from './ChatInput';
import { SuggestedQuestions } from './SuggestedQuestions';

interface AIChatWindowProps {
  user: UserAccount;
  messages: AIMessage[];
  inputValue: string;
  onInputChange: (val: string) => void;
  sending: boolean;
  errorText: string | null;
  lastFailedPrompt: string | null;
  aiUnavailable: boolean;
  onSendMessage: (message: string) => void;
  onRetry: () => void;
  onNewConversation: () => void;
  onClearConversation: () => void;
  onTransferDraft?: (draftText: string) => void;
}

export function AIChatWindow({
  user,
  messages,
  inputValue,
  onInputChange,
  sending,
  errorText,
  lastFailedPrompt,
  aiUnavailable,
  onSendMessage,
  onRetry,
  onNewConversation,
  onClearConversation,
  onTransferDraft,
}: AIChatWindowProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, errorText]);

  return (
    <div className="flex flex-col h-[calc(100vh-14rem)] min-h-[520px] bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Chat Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#123D7A] text-white flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-display font-semibold text-sm text-slate-900 truncate">
              CARDMRI Assist
            </div>
            <div className="text-xs text-slate-500 truncate">
              Your Intelligent Academic &amp; Financial Companion
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNewConversation}
            disabled={sending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Conversation</span>
          </button>
          <button
            type="button"
            onClick={onClearConversation}
            disabled={messages.length === 0 || sending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-red-700 hover:border-red-200 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Scrollable Transcript */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-slate-50/40">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto py-4 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <h3 className="font-display font-semibold text-base text-slate-900">
                Welcome, {user.fullName}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                {user.role === 'student' &&
                  'I can explain your verified enrollment, scholarship classification, tuition status, exam clearance, and academic calendar dates.'}
                {user.role === 'finance' &&
                  'I can summarize verified collections, outstanding receivables, scholarship tiers, overdue student accounts, pending promissory note requests, and read-only payment anomaly scans.'}
                {user.role === 'admin' &&
                  'I can summarize institutional enrollment and collection metrics, scholarship statistics, explain semester settings, summarize audit logs, and help draft official announcements for your review.'}
              </p>
              <p className="text-xs text-slate-500">
                Explanations are grounded in live portal records. Official approvals, payments, and publications remain strictly inside your manual workflow.
              </p>
            </div>

            <SuggestedQuestions
              role={user.role}
              onSelect={onSendMessage}
              disabled={sending || aiUnavailable}
            />
          </div>
        ) : (
          messages.map((msg) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              userRole={user.role}
              onTransferDraft={onTransferDraft}
            />
          ))
        )}

        {sending && (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#123D7A] text-white flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#123D7A]" />
              <span>CARDMRI Assist is reviewing verified portal records…</span>
            </div>
          </div>
        )}

        {errorText && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border border-amber-300 bg-amber-50 text-sm text-amber-950">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{errorText}</span>
            </div>
            {lastFailedPrompt && (
              <button
                type="button"
                disabled={sending}
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white border border-amber-300 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Now</span>
              </button>
            )}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      <ChatInput
        value={inputValue}
        onChange={onInputChange}
        onSend={onSendMessage}
        disabled={sending || aiUnavailable}
        placeholder={
          aiUnavailable
            ? 'CARDMRI Assist is currently unavailable. Please contact the Administrator.'
            : undefined
        }
      />
    </div>
  );
}
