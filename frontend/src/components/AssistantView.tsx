import React, { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus, Send, Trash2 } from 'lucide-react';
import {
  ChatAction,
  ChatMessage,
  ChatSessionType,
  DealerDatabase,
  ProposedBookingActionPayload,
  ProposedRepairPlanPayload,
  RepairCategoryId,
} from '../types/dealer';
import { buildAIContextSnapshot, formatDateTimeLocal } from '../services/dealerStore';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface AssistantViewProps {
  db: DealerDatabase;
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onCreateSession: (title: string, sessionType: ChatSessionType, relatedServiceRecordId?: string) => string;
  onDeleteSession: (sessionId: string) => void;
  onAppendMessage: (msg: Omit<ChatMessage, 'id' | 'createdAt'>) => ChatMessage;
  onExecuteChatAction: (messageId: string, action: ChatAction, decision: 'APPROVE' | 'REJECT') => void;
}

export function AssistantView({
  db,
  activeSessionId,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onAppendMessage,
  onExecuteChatAction,
}: AssistantViewProps) {
  const [filterType, setFilterType] = useState<'ALL' | ChatSessionType>('ALL');
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const sessions = db.chatSessions
    .filter((s) => filterType === 'ALL' || s.sessionType === filterType)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const activeSession =
    db.chatSessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? db.chatSessions[0];

  const messages = activeSession
    ? db.chatMessages.filter((m) => m.sessionId === activeSession.id)
    : [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeSession?.id]);

  const linkedSr = activeSession?.relatedServiceRecordId
    ? db.serviceRecords.find((s) => s.id === activeSession.relatedServiceRecordId)
    : undefined;
  const linkedVeh = linkedSr ? db.vehicles.find((v) => v.id === linkedSr.vehicleId) : undefined;
  const linkedModel = db.vehicleModels.find((m) => m.id === linkedVeh?.modelId);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !prompt.trim() || sending) return;

    const userText = prompt.trim();
    setPrompt('');
    setSending(true);

    onAppendMessage({
      sessionId: activeSession.id,
      role: 'user',
      content: userText,
    });

    try {
      const historyForApi = [
        ...messages.filter((m) => !m.isError).map((m) => ({ role: m.role, content: m.content })),
        { role: 'user' as const, content: userText },
      ];

      const contextSnapshot = buildAIContextSnapshot(
        db,
        activeSession.sessionType,
        activeSession.relatedServiceRecordId,
      );

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatType: activeSession.sessionType,
          messages: historyForApi,
          contextSnapshot,
        }),
      });

      const payload = await response.json();
      if (!response.ok || payload.error) {
        onAppendMessage({
          sessionId: activeSession.id,
          role: 'assistant',
          content:
            payload.error ||
            'AI assistant is currently unavailable. Manual booking, inspection, and approval workflows remain fully usable.',
          isError: true,
        });
        return;
      }

      const data = payload.data ?? {};
      let action: ChatAction | undefined;

      if (activeSession.sessionType === 'BOOKING' && data.hasProposedBooking && data.proposedBooking) {
        const bp = data.proposedBooking as ProposedBookingActionPayload;
        action = {
          id: `act-${Date.now().toString(36)}`,
          actionType: 'CREATE_BOOKING',
          status: 'PROPOSED',
          bookingPayload: bp,
        };
      }

      if (activeSession.sessionType === 'SERVICE_ASSISTANCE' && data.hasProposedPlan && data.proposedPlan) {
        const pp = data.proposedPlan as {
          serviceRecordId: string;
          categoryId: string;
          categoryName: string;
          estimatedDays: number;
          partIds: string[];
          rationale: string;
        };
        const planPayload: ProposedRepairPlanPayload = {
          serviceRecordId: pp.serviceRecordId,
          categoryId: pp.categoryId as RepairCategoryId,
          categoryName: pp.categoryName,
          estimatedDays: pp.estimatedDays,
          partIds: Array.isArray(pp.partIds) ? pp.partIds : [],
          rationale: pp.rationale,
        };
        action = {
          id: `act-${Date.now().toString(36)}`,
          actionType: 'APPLY_REPAIR_PLAN',
          status: 'PROPOSED',
          planPayload,
        };
      }

      onAppendMessage({
        sessionId: activeSession.id,
        role: 'assistant',
        content: String(data.reply ?? 'No reply returned.'),
        advisorySummary: typeof data.advisorySummary === 'string' && data.advisorySummary ? data.advisorySummary : undefined,
        suggestedCategoryId: typeof data.suggestedCategoryId === 'string' && data.suggestedCategoryId ? data.suggestedCategoryId : undefined,
        suggestedCategoryName: typeof data.suggestedCategoryName === 'string' && data.suggestedCategoryName ? data.suggestedCategoryName : undefined,
        estimatedDays: typeof data.estimatedDays === 'number' ? data.estimatedDays : undefined,
        recommendedChecks: Array.isArray(data.recommendedChecks) ? data.recommendedChecks : undefined,
        followUpQuestions: Array.isArray(data.followUpQuestions) ? data.followUpQuestions : undefined,
        action,
      });
    } catch {
      onAppendMessage({
        sessionId: activeSession.id,
        role: 'assistant',
        content:
          'Unable to reach the AI assistant endpoint. Manual dealership workflows continue to operate normally.',
        isError: true,
      });
    } finally {
      setSending(false);
    }
  };

  const quickPrompts =
    activeSession?.sessionType === 'BOOKING'
      ? [
          'Check repair and general slot availability for the next 4 days.',
          'What is the earliest date available for a 2-day repair?',
          'How do multi-day repair slot reservations work?',
        ]
      : [
          'Summarize the inspection findings and suggest a repair category.',
          'Check stock availability and warranty coverage for this vehicle.',
          'Propose a preliminary repair plan for Service Manager approval.',
        ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch min-h-[520px] lg:h-[calc(100vh-196px)]">
      {/* Left Sessions List */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden max-h-[300px] lg:max-h-none">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const id = onCreateSession('New Booking Conversation', 'BOOKING');
                onSelectSession(id);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors whitespace-nowrap"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              Booking Chat
            </button>
            <button
              type="button"
              onClick={() => {
                const firstActive = db.serviceRecords.find((s) => s.status !== 'COMPLETED');
                const id = onCreateSession(
                  'Service Advisory Chat',
                  'SERVICE_ASSISTANCE',
                  firstActive?.id,
                );
                onSelectSession(id);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              Service Advisory
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['ALL', 'All'],
                ['BOOKING', 'Booking'],
                ['SERVICE_ASSISTANCE', 'Service'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterType(k)}
                className={`flex-1 py-1 text-[12.5px] font-medium rounded-md transition-colors ${
                  filterType === k ? 'bg-white text-[#1b2430] shadow-sm' : 'text-slate-600 hover:text-[#1b2430]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {sessions.length === 0 ? (
            <div className="p-6 text-center text-[13.5px] text-slate-500">No saved conversations yet.</div>
          ) : (
            sessions.map((s) => {
              const count = db.chatMessages.filter((m) => m.sessionId === s.id).length;
              const isSelected = activeSession?.id === s.id;
              return (
                <div
                  key={s.id}
                  className={`px-4 py-3 flex items-start justify-between gap-2 transition-colors ${
                    isSelected ? 'bg-[#e6f6fc]' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSession(s.id)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p className={`text-[13.5px] font-medium truncate ${isSelected ? 'text-[#0077a8]' : 'text-[#1b2430]'}`}>
                      {s.title}
                    </p>
                    <p className="text-[12.5px] text-slate-500 mt-0.5">
                      {s.sessionType === 'BOOKING' ? 'Booking Assistant' : 'Service Assistance'} · {count} msgs
                    </p>
                    <p className="text-[12.5px] font-mono text-slate-400 mt-0.5">
                      {formatDateTimeLocal(s.updatedAt)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTargetId(s.id)}
                    aria-label="Delete conversation"
                    className="p-1.5 text-slate-400 hover:text-red-700 rounded transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Chat Workspace */}
      <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
        {!activeSession ? (
          <div className="flex-1 flex items-center justify-center p-10 text-sm text-slate-500">
            Create or select a persistent chat session to begin.
          </div>
        ) : (
          <>
            <header className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em] truncate">{activeSession.title}</h2>
                <p className="text-[13.5px] text-slate-500 mt-0.5">
                  {activeSession.sessionType === 'BOOKING'
                    ? 'Booking Assistant · Proposals require confirmation before reserving slots'
                    : 'Service Advisory · Recommendations require Service Manager approval'}
                </p>
              </div>
              {linkedSr && (
                <div className="text-[13.5px] text-slate-600 text-right">
                  <span className="font-mono font-medium text-[#1b2430]">{linkedVeh?.registrationNumber}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span>{linkedModel?.name}</span>
                </div>
              )}
            </header>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {messages.length === 0 && (
                <div className="py-10 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-700">Conversation started</p>
                  <p className="text-[13.5px] text-slate-500 max-w-md mx-auto">
                    All user prompts, assistant recommendations, and action approval outcomes are saved persistently to this session.
                  </p>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 text-[12.5px] text-slate-400 mb-1">
                    <span>{msg.role === 'user' ? 'You' : activeSession.sessionType === 'BOOKING' ? 'Booking Assistant' : 'Service Advisory AI'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{formatDateTimeLocal(msg.createdAt)}</span>
                  </div>

                  <div
                    className={`max-w-2xl rounded-xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#007fb2] text-white'
                        : msg.isError
                          ? 'bg-red-50 border border-red-200 text-red-800'
                          : 'bg-slate-50 border border-slate-200 text-slate-800'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>

                    {(msg.advisorySummary || msg.suggestedCategoryName || (msg.recommendedChecks && msg.recommendedChecks.length > 0)) && (
                      <div className="mt-3 pt-3 border-t border-slate-200 space-y-2 text-[13.5px]">
                        {msg.advisorySummary && (
                          <p className="text-slate-700">
                            <span className="font-semibold text-[#1b2430]">Summary:</span> {msg.advisorySummary}
                          </p>
                        )}
                        {(msg.suggestedCategoryName || msg.estimatedDays) && (
                          <p className="text-slate-700">
                            {msg.suggestedCategoryName && (
                              <>
                                <span className="font-semibold text-[#1b2430]">Suggested Category:</span>{' '}
                                {msg.suggestedCategoryName}
                              </>
                            )}
                            {msg.suggestedCategoryName && msg.estimatedDays && <span className="mx-2 text-slate-300">·</span>}
                            {msg.estimatedDays && (
                              <>
                                <span className="font-semibold text-[#1b2430]">Preliminary Duration:</span>{' '}
                                <span className="font-mono">{msg.estimatedDays} day(s)</span>
                              </>
                            )}
                          </p>
                        )}
                        {msg.recommendedChecks && msg.recommendedChecks.length > 0 && (
                          <div>
                            <p className="font-semibold text-[#1b2430] mb-1">Recommended Checks</p>
                            <ul className="list-disc list-inside space-y-0.5 text-slate-600">
                              {msg.recommendedChecks.map((check, i) => (
                                <li key={i}>{check}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    {msg.followUpQuestions && msg.followUpQuestions.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200/80 text-[13.5px] text-slate-600">
                        <span className="font-medium text-slate-800">Follow-up:</span>{' '}
                        {msg.followUpQuestions.join(' ')}
                      </div>
                    )}

                    {/* Proposed Action Card requiring explicit confirmation */}
                    {msg.action && (
                      <div className="mt-3 pt-3 border-t border-slate-200 space-y-2.5 text-[13.5px]">
                        {msg.action.actionType === 'CREATE_BOOKING' && msg.action.bookingPayload && (
                          <div className="space-y-1">
                            <p className="font-semibold text-[#1b2430]">Proposed Booking Action</p>
                            <p className="text-slate-700">
                              {msg.action.bookingPayload.customerName} · {msg.action.bookingPayload.vehicleLabel}
                            </p>
                            <p className="font-mono text-slate-600">
                              {msg.action.bookingPayload.serviceType} · {msg.action.bookingPayload.startDate} ({msg.action.bookingPayload.durationDays}d)
                            </p>
                            <p className="text-slate-600">{msg.action.bookingPayload.summary}</p>
                          </div>
                        )}

                        {msg.action.actionType === 'APPLY_REPAIR_PLAN' && msg.action.planPayload && (
                          <div className="space-y-1">
                            <p className="font-semibold text-[#1b2430]">Proposed Repair Plan (Requires Manager Approval)</p>
                            <p className="text-slate-700">
                              {msg.action.planPayload.categoryName} · {msg.action.planPayload.estimatedDays} day(s)
                            </p>
                            <p className="text-slate-600">{msg.action.planPayload.rationale}</p>
                          </div>
                        )}

                        {msg.action.status === 'PROPOSED' ? (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => onExecuteChatAction(msg.id, msg.action!, 'APPROVE')}
                              className="px-3 py-1.5 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors"
                            >
                              {msg.action.actionType === 'CREATE_BOOKING' ? 'Confirm & Reserve Slot' : 'Approve & Apply Plan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onExecuteChatAction(msg.id, msg.action!, 'REJECT')}
                              className="px-3 py-1.5 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                            >
                              Dismiss
                            </button>
                          </div>
                        ) : (
                          <p
                            className={`font-medium ${
                              msg.action.status === 'EXECUTED'
                                ? 'text-emerald-700'
                                : msg.action.status === 'FAILED'
                                  ? 'text-red-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {msg.action.resultMessage || `Action status: ${msg.action.status}`}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="text-[13.5px] text-slate-500">Checking live dealership data and preparing response...</div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <footer className="p-4 border-t border-slate-200 space-y-2.5 bg-slate-50/50">
              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setPrompt(qp)}
                    className="px-2.5 py-1 text-[12.5px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:border-slate-300 hover:text-[#1b2430] transition-colors"
                  >
                    {qp}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSend} className="flex items-center gap-2">
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  disabled={sending}
                  placeholder={
                    activeSession.sessionType === 'BOOKING'
                      ? 'Describe service needed, customer/vehicle, or preferred date...'
                      : 'Describe symptoms, inspection findings, or ask about warranty & stock...'
                  }
                  className="flex-1 px-3.5 py-2.5 text-[13.5px] bg-white border border-slate-200 rounded-lg focus:border-[#007fb2]"
                />
                <button
                  type="submit"
                  disabled={sending || !prompt.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </footer>
          </>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        title="Delete Chat Session"
        description="This will permanently remove the selected conversation history from local storage. Booking and service records already created will not be affected."
        confirmLabel="Delete Session"
        destructive
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (deleteTargetId) onDeleteSession(deleteTargetId);
        }}
      />
    </div>
  );
}
