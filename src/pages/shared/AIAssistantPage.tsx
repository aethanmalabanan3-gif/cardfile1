import { useCallback, useEffect, useRef, useState } from 'react';
import { History, Trash2 } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import type { AIConversation, AIMessage, AIStatusInfo, UserAccount } from '../../types/portal';
import { AIStatusIndicator } from '../../components/ai/AIStatusIndicator';
import { AIChatWindow } from '../../components/ai/AIChatWindow';

interface AIAssistantPageProps {
  user: UserAccount;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onTransferDraft?: (draftText: string) => void;
}

const FRIENDLY_HIGH_DEMAND_MSG =
  'CARDMRI Assist is temporarily experiencing high demand. Your message is safe. Please try again in a moment.';

export function AIAssistantPage({ user, onNotify, onTransferDraft }: AIAssistantPageProps) {
  const [status, setStatus] = useState<AIStatusInfo | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const sendingLockRef = useRef(false);

  const loadStatusAndHistory = useCallback(async (convId?: string | null) => {
    try {
      const [aiStat, hist] = await Promise.all([
        apiRequest<AIStatusInfo>('/api/ai/status'),
        apiRequest<{ conversations: AIConversation[]; messages: AIMessage[] }>(
          convId ? `/api/ai/history?conversationId=${encodeURIComponent(convId)}` : '/api/ai/history',
        ),
      ]);
      setStatus(aiStat);
      setConversations(hist.conversations);
      if (convId) {
        setMessages(hist.messages);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Unable to load AI status.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatusAndHistory(null);
  }, [loadStatusAndHistory]);

  const handleSelectConversation = async (id: string) => {
    if (sendingLockRef.current) return;
    setActiveConvId(id);
    setErrorText(null);
    setLastFailedPrompt(null);
    try {
      const hist = await apiRequest<{ conversations: AIConversation[]; messages: AIMessage[] }>(
        `/api/ai/history?conversationId=${encodeURIComponent(id)}`,
      );
      setConversations(hist.conversations);
      setMessages(hist.messages);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load conversation.');
    }
  };

  const handleSendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || sendingLockRef.current) return;

    sendingLockRef.current = true;
    setErrorText(null);
    setLastFailedPrompt(null);
    setInputValue('');

    const optimisticMsg: AIMessage = {
      id: Date.now(),
      conversationId: activeConvId || 'pending',
      role: 'user',
      content: clean,
      sources: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setSending(true);

    try {
      const res = await apiRequest<{
        conversationId: string;
        messageId: number;
        reply: string;
        sources: Array<{ title: string; category: string; docDate: string }>;
      }>('/api/ai/chat', {
        method: 'POST',
        body: {
          message: clean,
          conversationId: activeConvId || undefined,
        },
      });

      setActiveConvId(res.conversationId);
      const assistantMsg: AIMessage = {
        id: res.messageId || Date.now() + 1,
        conversationId: res.conversationId,
        role: 'assistant',
        content: res.reply,
        sources: res.sources || [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      await loadStatusAndHistory(res.conversationId);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : FRIENDLY_HIGH_DEMAND_MSG;
      setErrorText(rawMsg || FRIENDLY_HIGH_DEMAND_MSG);
      setLastFailedPrompt(clean);
      setInputValue((curr) => (curr.trim() ? curr : clean));
      setMessages((prev) => prev.filter((m) => m.id !== optimisticMsg.id));
      // Refresh status silently so circuit-breaker timer displays accurately
      apiRequest<AIStatusInfo>('/api/ai/status')
        .then((s) => setStatus(s))
        .catch(() => {});
    } finally {
      sendingLockRef.current = false;
      setSending(false);
    }
  };

  const handleNewConversation = () => {
    if (sendingLockRef.current) return;
    setActiveConvId(null);
    setMessages([]);
    setErrorText(null);
    setLastFailedPrompt(null);
  };

  const handleClearConversation = async () => {
    if (sendingLockRef.current) return;
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    try {
      await apiRequest(`/api/ai/history?conversationId=${encodeURIComponent(activeConvId)}`, {
        method: 'DELETE',
      });
      setActiveConvId(null);
      setMessages([]);
      await loadStatusAndHistory(null);
      onNotify('info', 'Conversation deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete conversation.');
    }
  };

  const handleDeleteById = async (id: string) => {
    try {
      await apiRequest(`/api/ai/history?conversationId=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
      await loadStatusAndHistory(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete conversation.');
    }
  };

  const aiUnavailable = Boolean(status && (!status.enabled || !status.configured));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            CARDMRI Assist
          </h1>
          <p className="text-sm text-slate-600">
            Role-aware academic and financial guidance grounded in your verified portal records.
          </p>
        </div>
        <AIStatusIndicator status={status} loading={statusLoading} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Conversation History Panel */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <History className="w-4 h-4 text-[#123D7A]" />
              <span>Previous Conversations</span>
            </div>
            <span className="font-mono text-xs text-slate-400">{conversations.length}</span>
          </div>

          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 leading-relaxed">
              No saved conversations yet. Start asking questions to build your private history.
            </p>
          ) : (
            <div className="space-y-1 max-h-[380px] overflow-y-auto">
              {conversations.map((conv) => {
                const isSelected = conv.id === activeConvId;
                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                      isSelected ? 'bg-[#123D7A] text-white' : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectConversation(conv.id)}
                      className="flex-1 text-left truncate font-medium"
                    >
                      {conv.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteById(conv.id)}
                      aria-label="Delete conversation"
                      className={`p-1 rounded opacity-70 hover:opacity-100 ${
                        isSelected ? 'text-white' : 'text-slate-400 hover:text-red-600'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {status?.demoMode && (
            <p className="text-[11px] text-amber-700 pt-2 border-t border-slate-100 leading-snug">
              Demo Mode notice: sample accounts and test tuition figures are active for evaluation.
            </p>
          )}
        </div>

        {/* Main Chat Interface */}
        <div className="lg:col-span-9">
          <AIChatWindow
            user={user}
            messages={messages}
            inputValue={inputValue}
            onInputChange={setInputValue}
            sending={sending}
            errorText={errorText}
            lastFailedPrompt={lastFailedPrompt}
            aiUnavailable={aiUnavailable}
            onSendMessage={handleSendMessage}
            onRetry={() => {
              if (lastFailedPrompt) void handleSendMessage(lastFailedPrompt);
            }}
            onNewConversation={handleNewConversation}
            onClearConversation={handleClearConversation}
            onTransferDraft={onTransferDraft}
          />
        </div>
      </div>
    </div>
  );
}
