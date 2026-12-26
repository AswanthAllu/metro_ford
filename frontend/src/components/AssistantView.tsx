import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, CircleUserRound, Loader2, MessageSquarePlus, Send, Sparkles, Wrench } from 'lucide-react';
import { DealerDatabase, UserRole } from '../types/dealer';
import { AiRepairAnalysisDto, ChatMessageDto, ChatSessionDto, dealerApi } from '../services/api';
import { formatDateTimeLocal } from '../services/dealerStore';

interface AssistantViewProps {
  db: DealerDatabase;
  role: UserRole;
  selectedServiceRecordId?: string | null;
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onWorkspaceRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function AssistantView({
  db,
  role,
  selectedServiceRecordId,
  activeSessionId,
  onSelectSession,
  onWorkspaceRefresh,
  onToast,
}: AssistantViewProps) {
  const isBookingAssistant = role === 'CUSTOMER' || role === 'SERVICE_DESK';

  // Customer session-based chat state
  const [sessions, setSessions] = useState<ChatSessionDto[]>([]);
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Staff Service Manager AI state
  const activeServiceRecords = db.serviceRecords.filter((sr) => sr.status !== 'COMPLETED');
  const [selectedSrId, setSelectedSrId] = useState<string>(selectedServiceRecordId ?? activeServiceRecords[0]?.id ?? '');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AiRepairAnalysisDto | null>(null);
  const [submittingPlan, setSubmittingPlan] = useState(false);
  const [repairDays, setRepairDays] = useState<1 | 2 | 3>(1);
  const [inspCategory, setInspCategory] = useState<string>('brakes');
  const [inspFindings, setInspFindings] = useState<string>('');
  const [inspObservations, setInspObservations] = useState<string>('');
  const [inspDays, setInspDays] = useState<number>(1);
  const [savingInsp, setSavingInsp] = useState(false);
  const [smChatMessages, setSmChatMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [smChatInput, setSmChatInput] = useState('');
  const [smChatBusy, setSmChatBusy] = useState(false);

  const effectiveSrId = activeServiceRecords.some((s) => s.id === selectedSrId)
    ? selectedSrId
    : activeServiceRecords[0]?.id ?? '';
  const selectedSr = activeServiceRecords.find((s) => s.id === effectiveSrId);
  const hasInspection = Boolean(selectedSr?.inspection);

  const loadCustomerSessions = useCallback(async () => {
    if (!isBookingAssistant) return;
    setLoadingSessions(true);
    setChatError(null);
    const res = await dealerApi.listChatSessions();
    setLoadingSessions(false);
    if (!res.ok) {
      setChatError(res.error ?? 'Failed to load chat sessions.');
      return;
    }
    const list = res.data ?? [];
    setSessions(list);
    if (list.length > 0 && !list.some((s) => s.id === activeSessionId)) {
      onSelectSession(list[0].id);
    }
  }, [isBookingAssistant, activeSessionId, onSelectSession]);

  useEffect(() => {
    void loadCustomerSessions();
  }, [loadCustomerSessions]);

  useEffect(() => {
    if (isBookingAssistant) return;
    let cancelled = false;
    void dealerApi.getServiceManagerAiChat().then((res) => {
      if (cancelled || !res.ok || !res.data?.messages) return;
      setSmChatMessages(res.data.messages);
    });
    return () => {
      cancelled = true;
    };
  }, [isBookingAssistant]);

  const effectiveSessionId = sessions.some((s) => s.id === activeSessionId)
    ? activeSessionId
    : sessions[0]?.id ?? '';

  useEffect(() => {
    if (!isBookingAssistant || !effectiveSessionId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    void dealerApi.getChatMessages(effectiveSessionId).then((res) => {
      if (cancelled) return;
      setLoadingMessages(false);
      if (!res.ok) {
        setChatError(res.error ?? 'Failed to load chat history.');
        return;
      }
      setMessages(res.data ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [isBookingAssistant, effectiveSessionId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, effectiveSessionId]);

  const handleNewSession = async () => {
    setChatError(null);
    const res = await dealerApi.createChatSession(`Service Inquiry ${sessions.length + 1}`);
    if (!res.ok || !res.data) {
      onToast(res.error ?? 'Failed to create chat session.', 'error');
      return;
    }
    setSessions((prev) => [res.data!, ...prev]);
    onSelectSession(res.data.id);
  };

  const handleSendCustomerMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || sending) return;

    let targetSessionId = effectiveSessionId;
    if (!targetSessionId) {
      const created = await dealerApi.createChatSession('Service Booking Inquiry');
      if (!created.ok || !created.data) {
        setChatError(created.error ?? 'Could not start chat session.');
        return;
      }
      setSessions([created.data]);
      targetSessionId = created.data.id;
      onSelectSession(targetSessionId);
    }

    const text = prompt.trim();
    setPrompt('');
    setSending(true);
    setChatError(null);

    const res = await dealerApi.sendChatMessage(targetSessionId, text);
    setSending(false);
    if (!res.ok || !res.data) {
      setChatError(res.error ?? 'Failed to send message.');
      return;
    }
    setMessages((prev) => [...prev, ...res.data!]);
    if (role === 'SERVICE_DESK') {
      void onWorkspaceRefresh();
    }
  };

  const handleRunRepairAnalysis = async () => {
    if (!effectiveSrId || analyzing) return;
    setAnalyzing(true);
    setAnalysis(null);
    const res = await dealerApi.runAiRepairAnalysis(effectiveSrId);
    setAnalyzing(false);
    if (!res.ok || !res.data) {
      onToast(res.error ?? 'Record an inspection before running AI repair analysis.', 'error');
      return;
    }
    setAnalysis(res.data);
    const distinctSkills = new Set(
      (res.data.proposedRepairActions ?? []).flatMap((a) => a.requiredSkills ?? []),
    );
    const nextDays = distinctSkills.size <= 1 ? 1 : distinctSkills.size >= 3 ? 3 : 2;
    setRepairDays(nextDays);
  };

  const handleCreateProposalFromAnalysis = async () => {
    if (!effectiveSrId || !analysis || submittingPlan) return;
    setSubmittingPlan(true);
    const items = analysis.proposedRepairActions.map((act) => ({
      description: act.description,
      category: act.requiredSkills[0] ?? 'engine_mechanical',
      suggested_part_ids: act.suggestedPartIds,
    }));
    const res = await dealerApi.reviseRepairPlan(effectiveSrId, {
      items,
      estimated_days: repairDays,
      estimated_total: analysis.estimatedCost.estimatedTotal,
      notes: `Generated via ${analysis.agentName} (${analysis.mode ?? 'DEMO_MODE'})`,
    });
    setSubmittingPlan(false);
    if (!res.ok) {
      onToast(res.error ?? 'Failed to submit repair plan proposal.', 'error');
      return;
    }
    onToast('Repair proposal submitted.');
    await onWorkspaceRefresh();
  };

  const handleSaveInspectionAndAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveSrId || savingInsp || analyzing) return;
    if (!inspFindings.trim()) {
      onToast('Please enter physical inspection findings.', 'error');
      return;
    }
    setSavingInsp(true);
    const inspRes = await dealerApi.recordInspection(effectiveSrId, {
      physicalFindings: inspFindings.trim(),
      diagnosticObservations: inspObservations.trim() || selectedSr?.reportedConcern || '',
      repairCategoryId: inspCategory,
      estimatedDays: inspDays,
      recommendedPartIds: [],
    });
    setSavingInsp(false);
    if (!inspRes.ok) {
      onToast(inspRes.error ?? 'Failed to record inspection.', 'error');
      return;
    }
    onToast('Inspection recorded. Running AI analysis...');
    await onWorkspaceRefresh();
    await handleRunRepairAnalysis();
  };

  const handleSendSmChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = smChatInput.trim();
    if (!text || smChatBusy) return;
    const nextHistory = [...smChatMessages, { role: 'user' as const, content: text }];
    setSmChatMessages(nextHistory);
    setSmChatInput('');
    setSmChatBusy(true);
    const res = await dealerApi.serviceManagerAiChat({
      service_order_id: effectiveSrId || undefined,
      messages: nextHistory,
    });
    setSmChatBusy(false);
    if (!res.ok || !res.data) {
      onToast(res.error ?? 'Service Manager AI chat failed.', 'error');
      return;
    }
    setSmChatMessages((prev) => [...prev, { role: 'assistant', content: res.data!.reply }]);
    await onWorkspaceRefresh();
  };

  if (!isBookingAssistant) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-[#b7b2b3]/40 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0d416b] text-white">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0d416b]">AI workshop tools</p>
              <h2 className="mt-1 font-display text-lg font-semibold text-[#0d416b]">
                Service Manager AI – Inspection & Repair Analysis
              </h2>
              <p className="mt-1 text-sm text-[#232527]/70">
                Analyzes persisted vehicle inspections against warehouse parts & pricing to prepare structured repair proposals.
              </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={effectiveSrId}
                onChange={(e) => setSelectedSrId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#232527]"
              >
                {activeServiceRecords.length === 0 && <option value="">No active service orders</option>}
                {activeServiceRecords.map((sr) => {
                  const veh = db.vehicles.find((v) => v.id === sr.vehicleId);
                  return (
                    <option key={sr.id} value={sr.id}>
                      {veh?.registrationNumber ?? sr.id.slice(0, 8)} · {sr.status}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={!effectiveSrId || analyzing}
                onClick={() => void handleRunRepairAnalysis()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0d416b] px-4 py-2 text-sm font-medium text-white hover:bg-[#232527] disabled:opacity-50"
              >
                {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
                Run AI Repair Analysis
              </button>
            </div>
          </div>
        </div>

        {effectiveSrId && !hasInspection && (
          <form onSubmit={(e) => void handleSaveInspectionAndAnalyze(e)} className="rounded-xl border border-[#00aae7]/40 bg-[#00aae7]/10/40 p-5 shadow-xs space-y-4">
            <div>
              <h3 className="font-['Outfit'] text-base font-semibold text-[#0D416B]">
                Record Inspection Findings (Required Before AI Analysis)
              </h3>
              <p className="text-xs text-[#232527]/80 mt-0.5">
                {selectedSr?.reportedConcern ? `Reported Concern: ${selectedSr.reportedConcern}` : 'Enter technician/manager inspection findings below.'}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#232527]/80">Primary Repair Category</span>
                <select
                  value={inspCategory}
                  onChange={(e) => setInspCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#232527]"
                >
                  <option value="brakes">Brakes</option>
                  <option value="ac_cooling">AC & Cooling</option>
                  <option value="engine_mechanical">Engine & Mechanical</option>
                  <option value="electrical">Electrical & HV Battery</option>
                  <option value="suspension_steering">Suspension & Steering</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#232527]/80">Estimated Repair Days</span>
                <select
                  value={inspDays}
                  onChange={(e) => setInspDays(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#232527]"
                >
                  <option value={1}>1 day</option>
                  <option value={2}>2 days</option>
                  <option value={3}>3 days</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Physical Findings *</span>
              <textarea
                rows={2}
                required
                value={inspFindings}
                onChange={(e) => setInspFindings(e.target.value)}
                placeholder="e.g., Front brake pads worn below 2mm, rotor scoring observed; AC cooling drops after 15 mins..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#232527]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Diagnostic Observations</span>
              <textarea
                rows={2}
                value={inspObservations}
                onChange={(e) => setInspObservations(e.target.value)}
                placeholder="e.g., Pedal vibration on test drive; OBD scan pending..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#232527]"
              />
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingInsp || analyzing}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0D416B] px-4 py-2 text-sm font-medium text-white hover:bg-[#232527] disabled:opacity-50"
              >
                {(savingInsp || analyzing) ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
                Save Inspection & Run AI Analysis
              </button>
            </div>
          </form>
        )}

        {analysis ? (
          <div className="rounded-xl border border-[#b7b2b3]/60 bg-white p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b7b2b3]/30 pb-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#00aae7]/10 px-2.5 py-0.5 font-mono text-xs font-medium text-[#0D416B]">
                  <Bot className="h-3.5 w-3.5 text-[#0d416b]" />
                  {analysis.agentName} · {analysis.mode ?? 'DEMO_MODE'}
                </span>
                <h3 className="mt-2 font-['Outfit'] text-base font-semibold text-[#232527]">
                  Structured Repair Proposal ({analysis.vehicleLabel})
                </h3>
              </div>
              <div className="text-right font-mono text-sm">
                <div className="text-xs text-[#8c8c8c]">Estimated Total ({analysis.estimatedCost.pricingSource})</div>
                <div className="text-lg font-semibold text-[#0D416B]">
                  ₹{analysis.estimatedCost.estimatedTotal.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg bg-[#f5f6f7] p-3.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#8c8c8c]">Confirmed Observations</div>
                <ul className="mt-1.5 list-disc pl-4 text-sm text-[#232527]/80">
                  {analysis.confirmedObservations.length > 0
                    ? analysis.confirmedObservations.map((o, i) => <li key={i}>{o}</li>)
                    : <li>None recorded</li>}
                </ul>
              </div>
              <div className="rounded-lg bg-[#f5f6f7] p-3.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#8c8c8c]">Recommended Further Checks</div>
                <ul className="mt-1.5 list-disc pl-4 text-sm text-[#232527]/80">
                  {analysis.recommendedFurtherChecks.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-end gap-3">
              <label className="text-sm">Estimated repair duration
                <select
                  value={repairDays}
                  onChange={(event) => {
                    const v = Number(event.target.value);
                    setRepairDays(v === 3 ? 3 : v === 2 ? 2 : 1);
                  }}
                  className="ml-2 rounded border border-slate-300 px-2 py-1"
                >
                  <option value={1}>1 day</option>
                  <option value={2}>2 days</option>
                  <option value={3}>3 days</option>
                </select>
              </label>
              <button
                type="button"
                disabled={submittingPlan}
                onClick={() => void handleCreateProposalFromAnalysis()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0D416B] px-4 py-2 text-sm font-medium text-white hover:bg-[#232527] disabled:opacity-50"
              >
                {submittingPlan && <Loader2 className="h-4 w-4 animate-spin" />}
                Submit Repair Proposal
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-[#8c8c8c]">
            Select an active service order with a recorded inspection and click <strong>Run AI Repair Analysis</strong>.
          </div>
        )}

        {/* Interactive Service Manager AI Chat */}
        <div className="overflow-hidden rounded-2xl border border-[#b7b2b3]/40 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#b7b2b3]/30 bg-white px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0d416b] text-white">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0d416b]">Workshop advisor</p>
              <h3 className="font-display text-base font-semibold text-[#232527]">
                Workshop Advisor AI Chat (Diagnostics, Work Distribution & Parts Reservation)
              </h3>
              <p className="mt-0.5 text-xs text-[#232527]/65">
                Ask about further inspections, feed new diagnostic results, balance technicians across checked-in vehicles, or reserve/release spare parts.
              </p>
              </div>
            </div>
          </div>
          <div className="max-h-96 min-h-64 overflow-y-auto bg-[#f5f6f7]/70 p-4 sm:p-5 space-y-4">
            {smChatMessages.length === 0 ? (
              <div className="mx-auto flex max-w-xl flex-col items-center py-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#0d416b] shadow-sm">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </span>
                <p className="mt-3 text-sm font-semibold text-[#232527]">How can I help with the workshop?</p>
                <p className="mt-1 text-xs leading-5 text-[#232527]/65">
                  Try: “What further checks are needed on {selectedSr ? (db.vehicles.find((v) => v.id === selectedSr.vehicleId)?.registrationNumber ?? 'this vehicle') : 'checked-in vehicles'}?”
                </p>
              </div>
            ) : (
              smChatMessages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex items-end gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {m.role === 'assistant' && (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0d416b] text-white">
                      <Bot className="h-4 w-4" aria-hidden="true" />
                    </span>
                  )}
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 whitespace-pre-wrap break-words shadow-sm ${
                      m.role === 'user'
                        ? 'rounded-br-md bg-[#0d416b] text-white'
                        : 'rounded-bl-md border border-[#b7b2b3]/35 bg-white text-[#232527]'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))
            )}
            {smChatBusy && (
              <div className="flex items-center gap-2 text-xs text-[#8c8c8c]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0d416b]" />
                Analyzing workshop schedule, technician workload & stock…
              </div>
            )}
          </div>
          <form onSubmit={(e) => void handleSendSmChat(e)} className="flex gap-2 border-t border-[#b7b2b3]/30 bg-white p-3 sm:p-4">
            <input
              type="text"
              value={smChatInput}
              onChange={(e) => setSmChatInput(e.target.value)}
              placeholder="Feed diagnostic results, ask for work distribution, or reserve/release parts..."
              className="min-w-0 flex-1 rounded-xl border border-[#b7b2b3]/60 bg-[#f5f6f7] px-4 py-3 text-sm text-[#232527] focus:bg-white"
            />
            <button
              type="submit"
              disabled={smChatBusy || !smChatInput.trim()}
              aria-label={smChatBusy ? 'Sending message' : 'Send message'}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0d416b] text-sm font-medium text-white hover:bg-[#232527] disabled:opacity-50"
            >
              {smChatBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="flex max-h-64 min-w-0 flex-col gap-3 rounded-2xl border border-[#b7b2b3]/40 bg-white p-4 shadow-sm lg:max-h-[680px]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0d416b]">Booking support</p>
            <h2 className="mt-1 font-display text-base font-semibold text-[#232527]">Conversations</h2>
          </div>
          <button
            type="button"
            onClick={() => void handleNewSession()}
            aria-label="Start new conversation"
            title="Start new conversation"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0d416b] text-white transition-colors hover:bg-[#232527]"
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {loadingSessions ? (
          <div role="status" className="py-6 text-center text-xs text-[#8c8c8c]">Loading conversations…</div>
        ) : sessions.length === 0 ? (
          <div className="rounded-xl bg-[#f5f6f7] px-3 py-5 text-center text-xs leading-5 text-[#232527]/65">
            No conversations yet. Send a message to start one.
          </div>
        ) : (
          <div className="min-h-0 space-y-1.5 overflow-y-auto">
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSession(s.id)}
                aria-pressed={s.id === effectiveSessionId}
                className={`w-full truncate rounded-xl px-3 py-3 text-left text-sm font-medium transition ${
                  s.id === effectiveSessionId
                    ? 'border border-[#0d416b]/20 bg-[#0d416b]/10 text-[#0d416b]'
                    : 'border border-transparent text-[#232527]/75 hover:bg-[#f5f6f7]'
                }`}
              >
                {s.title || 'Service Inquiry'}
              </button>
            ))}
          </div>
        )}
      </aside>

      <section aria-label="Booking assistant chat" className="flex h-[min(72vh,720px)] min-h-[480px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[#b7b2b3]/40 bg-white shadow-sm">
        <div className="flex items-center gap-3 border-b border-[#b7b2b3]/30 px-4 py-4 sm:px-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0d416b] text-white shadow-sm">
            <Bot className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0d416b]">Metro Ford Service</p>
            <h3 className="font-display text-base font-semibold text-[#232527]">
              Booking assistant <span className="font-normal text-[#232527]/65">· Alex</span>
            </h3>
            <p className="text-xs text-[#232527]/65">Booking availability, service questions, and repair parts</p>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto bg-[#f5f6f7]/70 p-4 sm:p-6">
          {loadingMessages ? (
            <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-[#232527]/65">
              <Loader2 className="h-4 w-4 animate-spin text-[#0d416b]" />
              Loading conversation…
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex max-w-md flex-col items-center py-8 text-center sm:py-14">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[#0d416b] shadow-sm">
                <Sparkles className="h-6 w-6" aria-hidden="true" />
              </span>
              <h4 className="mt-4 font-display text-lg font-semibold text-[#232527]">How can I help you today?</h4>
              <p className="mt-1 text-sm leading-6 text-[#232527]/65">
                Ask about your bookings, service availability, or parts for a repair.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {['Help me book a service', 'Check my bookings', 'Ask about repair parts'].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setPrompt(suggestion)}
                    className="rounded-full border border-[#0d416b]/20 bg-white px-3 py-2 text-xs font-medium text-[#0d416b] transition-colors hover:border-[#0d416b]/50 hover:bg-[#0d416b]/5"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex items-end gap-2.5 ${m.sender_type === 'CUSTOMER' ? 'justify-end' : 'justify-start'}`}
              >
                {m.sender_type !== 'CUSTOMER' && (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0d416b] text-white">
                    <Bot className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
                <div
                  className={`max-w-[min(85%,42rem)] rounded-2xl px-4 py-3 shadow-sm ${
                    m.sender_type === 'CUSTOMER'
                      ? 'rounded-br-md bg-[#0d416b] text-white'
                      : 'rounded-bl-md border border-[#b7b2b3]/35 bg-white text-[#232527]'
                  }`}
                >
                  <div className={`mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] ${
                    m.sender_type === 'CUSTOMER' ? 'text-white/70' : 'text-[#0d416b]'
                  }`}>
                    {m.sender_type === 'CUSTOMER' ? (
                      <><CircleUserRound className="h-3.5 w-3.5" aria-hidden="true" /> You</>
                    ) : (
                      <><Bot className="h-3.5 w-3.5" aria-hidden="true" /> {m.agent_name || 'Alex'}</>
                    )}
                    <span className="font-normal normal-case tracking-normal opacity-75">
                      {formatDateTimeLocal(m.created_at)}
                    </span>
                  </div>
                  <div className="whitespace-pre-wrap break-words text-sm leading-6">
                    {m.message_text}
                  </div>
                </div>
                {m.sender_type === 'CUSTOMER' && (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#232527] text-white">
                    <CircleUserRound className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
              </div>
            ))
          )}
          {sending && (
            <div role="status" className="flex items-end gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0d416b] text-white">
                <Bot className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#b7b2b3]/35 bg-white px-4 py-3 text-sm text-[#232527]/65 shadow-sm">
                <Loader2 className="h-4 w-4 animate-spin text-[#0d416b]" />
                Alex is typing…
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {chatError && (
          <div role="alert" className="mx-4 mb-2 rounded-lg border border-[#ef4048]/30 bg-[#ef4048]/10 px-3 py-2 text-xs text-[#ef4048] sm:mx-5">
            {chatError}
          </div>
        )}

        <form onSubmit={(e) => void handleSendCustomerMessage(e)} className="flex gap-2 border-t border-[#b7b2b3]/30 bg-white p-3 sm:p-4">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about available slots or service booking..."
            aria-label="Message Alex"
            className="min-w-0 flex-1 rounded-xl border border-[#b7b2b3]/60 bg-[#f5f6f7] px-4 py-3 text-sm focus:bg-white"
          />
          <button
            type="submit"
            disabled={sending || !prompt.trim()}
            aria-label={sending ? 'Sending message' : 'Send message'}
            title="Send message"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0d416b] text-white transition-colors hover:bg-[#232527] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </section>
    </div>
  );
}
