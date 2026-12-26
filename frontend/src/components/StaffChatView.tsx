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
      <div className="rounded-xl border border-[#b7b2b3]/40 bg-white p-4 shadow-xs space-y-3">
        <div className="px-2 pt-1">
          <h2 className="font-display text-base font-semibold text-[#0d416b]">Staff channels</h2>
          <p className="mt-1 text-xs text-[#232527]/65">Choose a conversation</p>
        </div>
        <div className="space-y-1.5">
          {CHANNELS.map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setChannel(ch.id)}
              className={`w-full rounded-lg px-3 py-2.5 text-left transition ${
                channel === ch.id
                  ? 'bg-[#0d416b]/10 border border-[#0d416b]/30 text-[#0d416b]'
                  : 'hover:bg-[#00aae7]/8 text-[#232527]/80'
              }`}
            >
              <div className="text-xs font-semibold">{ch.label}</div>
              <div className="text-[11px] text-[#8c8c8c] mt-0.5">{ch.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="flex h-[560px] min-w-0 flex-col rounded-xl border border-[#b7b2b3]/40 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-[#b7b2b3]/60 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#0d416b]" />
            <div>
              <h3 className="font-['Outfit'] text-base font-semibold text-[#0D416B]">
                {CHANNELS.find((c) => c.id === channel)?.label ?? channel}
              </h3>
              <p className="text-xs text-[#8c8c8c]">
                Internal staff communication (Service Manager, Inventory Manager, Technicians)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadMessages()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#b7b2b3]/60 px-3 py-1.5 text-xs font-medium text-[#232527]/80 hover:bg-[#00aae7]/8"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-[#f5f6f7]/60 p-5 space-y-3.5">
          {loading ? (
            <div className="py-12 text-center text-sm text-[#8c8c8c]">Loading messages…</div>
          ) : error ? (
            <div role="alert" className="rounded-lg border border-[#ef4048]/30 bg-[#ef4048]/10 p-4 text-sm text-[#ef4048]">
              {error}
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#8c8c8c]">
              No messages in this channel yet. Start coordinating below.
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender_user_id === currentUserId;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div className="mb-1 flex items-center gap-2 text-[11px] text-[#8c8c8c]">
                    <span className="font-semibold text-[#232527]/80">{m.sender_name}</span>
                    <span className="rounded bg-[#f5f6f7] px-1.5 py-0.5 font-mono text-[10px] text-[#0D416B]">
                      {m.sender_role}
                    </span>
                    <span>{formatDateTimeLocal(m.created_at)}</span>
                  </div>
                  <div
                    className={`max-w-[78%] rounded-xl px-4 py-2.5 text-sm ${
                      mine
                        ? 'bg-[#0d416b] text-white'
                        : 'border border-[#b7b2b3]/60 bg-[#f5f6f7] text-[#232527]'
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

        <form onSubmit={(e) => void handleSend(e)} className="border-t border-[#b7b2b3]/60 p-4 flex gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Message Service Manager, Inventory Manager, or Technicians..."
            className="min-w-0 flex-1 rounded-lg border border-[#b7b2b3]/70 px-3.5 py-2 text-sm focus:border-[#0d416b]"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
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
