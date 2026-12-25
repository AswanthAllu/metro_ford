import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, RefreshCw, Send } from 'lucide-react';
import { dealerApi, StaffChatMessageDto } from '../services/api';
import { formatDateTimeLocal } from '../services/dealerStore';

const CHANNELS = [
  { id: 'WORKSHOP_GENERAL', label: 'Workshop General', desc: 'Service Manager, Technicians & Bay updates' },
  { id: 'PARTS_COORDINATION', label: 'Parts & Inventory', desc: 'Inventory Manager & Workshop parts coordination' },
];

export function StaffChatView({
  currentUserId,
  onToast,
}: {
  currentUserId: string;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}) {
  const [channel, setChannel] = useState('WORKSHOP_GENERAL');
  const [messages, setMessages] = useState<StaffChatMessageDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    const res = await dealerApi.listStaffChatMessages(channel);
    if (!silent) setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Failed to load internal staff messages.');
      return;
    }
    setMessages(res.data ?? []);
  }, [channel]);

  useEffect(() => {
    void loadMessages();
    const timer = window.setInterval(() => void loadMessages(true), 10000);
    return () => window.clearInterval(timer);
  }, [loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, channel]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    const res = await dealerApi.sendStaffChatMessage(channel, text.trim());
    setSending(false);
    if (!res.ok || !res.data) {
      onToast(res.error ?? 'Failed to send message.', 'error');
      return;
    }
    setText('');
    setMessages((prev) => [...prev, res.data!]);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-2">
        <h2 className="font-['Outfit'] text-sm font-semibold text-[#0D416B]">Staff Channels</h2>
        <div className="space-y-1.5">
          {CHANNELS.map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setChannel(ch.id)}
              className={`w-full rounded-lg px-3 py-2.5 text-left transition ${
                channel === ch.id
                  ? 'bg-[#007FB2]/10 border border-[#007FB2]/30 text-[#0D416B]'
                  : 'hover:bg-slate-50 text-slate-700'
              }`}
            >
              <div className="text-xs font-semibold">{ch.label}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{ch.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="flex h-[560px] flex-col rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#007FB2]" />
            <div>
              <h3 className="font-['Outfit'] text-base font-semibold text-[#0D416B]">
                {CHANNELS.find((c) => c.id === channel)?.label ?? channel}
              </h3>
              <p className="text-xs text-slate-500">
                Internal staff communication (Service Manager, Inventory Manager, Technicians)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadMessages()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading messages…</div>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {error}
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No messages in this channel yet. Start coordinating below.
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender_user_id === currentUserId;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">{m.sender_name}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-[#0D416B]">
                      {m.sender_role}
                    </span>
                    <span>{formatDateTimeLocal(m.created_at)}</span>
                  </div>
                  <div
                    className={`max-w-[78%] rounded-xl px-4 py-2.5 text-sm ${
                      mine
                        ? 'bg-[#007FB2] text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    {m.message_text}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={(e) => void handleSend(e)} className="border-t border-slate-200 p-4 flex gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Message Service Manager, Inventory Manager, or Technicians..."
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#007FB2] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#007FB2] px-4 py-2 text-sm font-medium text-white hover:bg-[#0D416B] disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
