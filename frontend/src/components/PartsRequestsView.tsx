import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/apiClient';
import type { DealerDatabase, UserRole } from '../types/dealer';

interface PartsRequest {
  id: string;
  part_number: string;
  part_name: string;
  quantity: number;
  status: string;
}

export function PartsRequestsView({ db, role }: { db: DealerDatabase; role: UserRole }) {
  const [requests, setRequests] = useState<PartsRequest[]>([]);
  const [taskId, setTaskId] = useState(db.serviceTasks[0]?.id ?? '');
  const [partId, setPartId] = useState(db.parts[0]?.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiRequest<PartsRequest[]>('/api/inventory/parts-requests');
    setLoading(false);
    if (!result.ok || !result.data) {
      setError(result.error ?? 'Unable to load parts requests.');
      return;
    }
    setRequests(result.data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const createRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    const task = db.serviceTasks.find((item) => item.id === taskId);
    if (!task || !partId || busy) return;
    setBusy(true);
    setError(null);
    const result = await apiRequest('/api/inventory/parts-requests', {
      method: 'POST',
      body: JSON.stringify({ task_id: task.id, service_order_id: task.serviceRecordId, part_id: partId, quantity }),
    });
    if (!result.ok) setError(result.error ?? 'Unable to create request.');
    else await load();
    setBusy(false);
  };
  const review = async (id: string, decision: 'APPROVE' | 'REJECT', reason?: string) => {
    if (busy) return;
    if (decision === 'REJECT' && !reason?.trim()) {
      setError('A rejection reason is required.');
      return;
    }
    setBusy(true);
    setError(null);
    const result = await apiRequest(`/api/inventory/parts-requests/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(decision === 'REJECT' ? { decision, reason: reason?.trim() } : { decision }),
    });
    if (!result.ok) {
      setError(result.error ?? 'Unable to review request.');
    } else {
      setRejectingId(null);
      setRejectReason('');
      await load();
    }
    setBusy(false);
  };

  return <div className="space-y-5">
    {error && <p role="alert" className="rounded-lg bg-[#ef4048]/10 p-3 text-sm text-[#ef4048]">{error}</p>}
    {role === 'TECHNICIAN' && <form onSubmit={createRequest} className="grid gap-4 rounded-xl border border-[#b7b2b3]/40 bg-white p-6 sm:grid-cols-4">
      <div className="sm:col-span-4">
        <h2 className="font-display text-lg font-semibold text-[#0d416b]">Request a part</h2>
        <p className="mt-1 text-sm text-[#232527]/65">Select an assigned task and the part you need.</p>
      </div>
      <label className="text-sm font-medium">Assigned task<select required value={taskId} onChange={(e) => setTaskId(e.target.value)} className="mt-2 w-full rounded-lg border border-[#b7b2b3]/70 p-2.5 font-normal">
        <option value="">Select task</option>{db.serviceTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
      </select></label>
      <label className="text-sm font-medium">Part<select required value={partId} onChange={(e) => setPartId(e.target.value)} className="mt-2 w-full rounded-lg border border-[#b7b2b3]/70 p-2.5 font-normal">
        <option value="">Select part</option>{db.parts.map((part) => <option key={part.id} value={part.id}>{part.partNumber} - {part.name}</option>)}
      </select></label>
      <label className="text-sm font-medium">Quantity<input required type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="mt-2 w-full rounded-lg border border-[#b7b2b3]/70 p-2.5 font-normal" /></label>
      <button type="submit" disabled={busy || !taskId || !partId} className="self-end rounded-lg bg-[#0d416b] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#232527] disabled:opacity-50">Request Part</button>
    </form>}
    <section className="rounded-xl border border-[#b7b2b3]/40 bg-white p-6">
      <h2 className="font-display text-lg font-semibold text-[#0d416b]">Parts requests</h2>
      <p className="mt-1 text-sm text-[#232527]/65">Track requests and their current status.</p>
      {loading ? <p role="status" className="mt-4 text-sm">Loading requests...</p> :
        requests.length === 0 ? <p className="mt-5 rounded-lg bg-[#f5f6f7] p-5 text-sm text-[#232527]/65">No parts requests.</p> :
          <ul className="mt-4 divide-y divide-[#b7b2b3]/30">{requests.map((request) =>
            <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
              <div>
                <p className="font-semibold text-[#232527]">{request.part_name}</p>
                <p className="mt-1 text-xs text-[#232527]/65">{request.part_number} · Quantity {request.quantity}</p>
              </div>
              <span className="rounded-md bg-[#00aae7]/10 px-2.5 py-1 text-xs font-semibold text-[#0d416b]">{request.status.replaceAll('_', ' ')}</span>
              {role === 'INVENTORY_MANAGER' && request.status === 'PENDING' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy} onClick={() => void review(request.id, 'APPROVE')} className="rounded bg-[#0d416b] px-3 py-1 text-white disabled:opacity-50">Approve</button>
                  {rejectingId === request.id ? (
                    <>
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Rejection reason..."
                        className="rounded border border-slate-300 px-2.5 py-1 text-sm"
                        aria-label="Rejection reason"
                      />
                      <button
                        type="button"
                        disabled={busy || !rejectReason.trim()}
                        onClick={() => void review(request.id, 'REJECT', rejectReason)}
                        className="rounded bg-[#ef4048] px-3 py-1 text-white disabled:opacity-50"
                      >
                        Confirm Reject
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { setRejectingId(null); setRejectReason(''); setError(null); }}
                        className="rounded border border-slate-300 px-2.5 py-1 text-[#232527]/80"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => { setRejectingId(request.id); setRejectReason(''); setError(null); }}
                      className="rounded border border-[#ef4048]/40 px-3 py-1 text-[#ef4048] disabled:opacity-50"
                    >
                      Reject
                    </button>
                  )}
                </div>
              )}
            </li>)}</ul>}
    </section>
  </div>;
}
