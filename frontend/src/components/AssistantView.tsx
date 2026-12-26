import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Loader2, MessageSquarePlus, Send, Wrench } from 'lucide-react';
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
        <div className="rounded-xl border border-[#b7b2b3]/60 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-['Outfit'] text-lg font-semibold text-[#0D416B]">
                Service Manager AI – Inspection & Repair Analysis
              </h2>
              <p className="text-sm text-[#232527]/80">
                Analyzes persisted vehicle inspections against warehouse parts & pricing to prepare structured repair proposals.
              </p>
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
        <div className="rounded-xl border border-[#b7b2b3]/60 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-[#b7b2b3]/30 bg-[#f5f6f7] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-['Outfit'] text-sm font-semibold text-[#0D416B]">
                Workshop Advisor AI Chat (Diagnostics, Work Distribution & Parts Reservation)
              </h3>
              <p className="text-xs text-[#8c8c8c]">
                Ask about further inspections, feed new diagnostic results, balance technicians across checked-in vehicles, or reserve/release spare parts.
              </p>
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto p-4 space-y-3 bg-white">
            {smChatMessages.length === 0 ? (
              <div className="text-xs text-[#8c8c8c] py-4 text-center">
                Try: <em>&ldquo;What further checks are needed on {selectedSr ? (db.vehicles.find((v) => v.id === selectedSr.vehicleId)?.registrationNumber ?? 'this vehicle') : 'checked-in vehicles'}? Suggest repair duration, technician allocation across all checked-in vehicles, and reserve required parts.&rdquo;</em>
              </div>
            ) : (
              smChatMessages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-[#0D416B] text-white'
                        : 'bg-[#f5f6f7] text-[#232527] border border-[#b7b2b3]/60'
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
          <form onSubmit={(e) => void handleSendSmChat(e)} className="border-t border-[#b7b2b3]/60 p-3 flex gap-2 bg-[#f5f6f7]">
            <input
              type="text"
              value={smChatInput}
              onChange={(e) => setSmChatInput(e.target.value)}
              placeholder="Feed diagnostic results, ask for work distribution, or reserve/release parts..."
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#232527]"
            />
            <button
              type="submit"
              disabled={smChatBusy || !smChatInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d416b] px-4 py-2 text-sm font-medium text-white hover:bg-[#232527] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <div className="rounded-xl border border-[#b7b2b3]/60 bg-white p-4 shadow-xs flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-['Outfit'] text-sm font-semibold text-[#0D416B]">My Chat Sessions</h2>
          <button
            type="button"
            onClick={() => void handleNewSession()}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0d416b] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#232527]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New
          </button>
        </div>

        {loadingSessions ? (
          <div className="py-6 text-center text-xs text-[#8c8c8c]">Loading sessions…</div>
        ) : sessions.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#8c8c8c]">
            No sessions yet. Start a conversation below.
          </div>
        ) : (
          <div className="space-y-1.5">
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSession(s.id)}
                className={`w-full rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  s.id === effectiveSessionId
                    ? 'bg-[#0d416b]/10 text-[#0D416B] border border-[#0d416b]/30'
                    : 'text-[#232527]/80 hover:bg-[#00aae7]/8'
                }`}
              >
                {s.title || 'Service Inquiry'}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex h-[560px] flex-col rounded-xl border border-[#b7b2b3]/60 bg-white shadow-xs">
        <div className="border-b border-[#b7b2b3]/60 px-5 py-3.5 flex items-center justify-between">
          <div>
            <h3 className="font-['Outfit'] text-base font-semibold text-[#0D416B]">
              Metro Ford AI Booking Assistant (Alex)
            </h3>
            <p className="text-xs text-[#8c8c8c]">
              Checks live 3-day capacity & warehouse parts availability via backend tools
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loadingMessages ? (
            <div className="py-12 text-center text-sm text-[#8c8c8c]">Loading messages…</div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#8c8c8c]">
              Ask Alex about booking availability, general servicing, or repair parts status.
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.sender_type === 'CUSTOMER' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[80%] rounded-xl px-4 py-2.5 text-sm ${
                    m.sender_type === 'CUSTOMER'
                      ? 'bg-[#0d416b] text-white'
                      : 'border border-[#b7b2b3]/60 bg-[#f5f6f7] text-[#232527]'
                  }`}
                >
                  {m.agent_name && (
                    <div className="mb-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0d416b]">
                      {m.agent_name}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap">{m.message_text}</div>
                </div>
                <span className="mt-1 text-[10px] text-[#8c8c8c]">
                  {formatDateTimeLocal(m.created_at)}
                </span>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {chatError && (
          <div className="mx-5 mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {chatError}
          </div>
        )}

        <form onSubmit={(e) => void handleSendCustomerMessage(e)} className="border-t border-[#b7b2b3]/60 p-4 flex gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about available slots or service booking..."
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#0d416b] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !prompt.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d416b] px-4 py-2 text-sm font-medium text-white hover:bg-[#232527] disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
