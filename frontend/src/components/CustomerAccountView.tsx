import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/apiClient';

type Profile = { id: string; name: string; email: string | null };
type HistoryItem = {
  booking_id: string;
  booking_date: string;
  booking_status: string;
  service_order_status: string | null;
};

export function CustomerAccountView({ view }: { view: 'profile' | 'history' }) {
  const { refreshMe } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const request = view === 'profile'
      ? apiRequest<Profile>('/api/customers/me')
      : apiRequest<HistoryItem[]>('/api/customers/me/history');
    void request.then((result) => {
      if (!active) return;
      setLoading(false);
      if (!result.ok || !result.data) {
        setError(result.error ?? 'Unable to load account information.');
      } else if (Array.isArray(result.data)) {
        setHistory(result.data);
      } else {
        setProfile(result.data);
      }
    });
    return () => { active = false; };
  }, [view]);

  if (loading) return <p role="status" className="rounded-xl border border-[#b7b2b3]/40 bg-white p-6 text-sm text-[#232527]/70">Loading account information...</p>;
  if (error && (view === 'history' || !profile)) return <p role="alert" className="rounded-xl border border-[#ef4048]/40 bg-white p-6 text-sm text-[#ef4048]">{error}</p>;
  if (view === 'history') {
    return <section className="rounded-xl border border-[#b7b2b3]/40 bg-white p-6">
      <h2 className="font-display text-xl font-semibold text-[#0d416b]">Service history</h2>
      <p className="mt-1 text-sm text-[#232527]/65">Review your previous bookings and service progress.</p>
      {history.length === 0 ? <p className="mt-5 rounded-lg bg-[#f5f6f7] p-5 text-sm text-[#232527]/65">No service history yet.</p> :
        <ul className="mt-5 divide-y divide-[#b7b2b3]/30">{history.map((item) =>
          <li key={item.booking_id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
            <span className="font-semibold text-[#0d416b]">{new Date(item.booking_date).toLocaleDateString()}</span>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-md bg-[#00aae7]/10 px-2.5 py-1 text-xs font-medium text-[#0d416b]">Booking: {item.booking_status.replaceAll('_', ' ')}</span>
              {item.service_order_status && <span className="rounded-md bg-[#f5f6f7] px-2.5 py-1 text-xs font-medium text-[#232527]/80">Service: {item.service_order_status.replaceAll('_', ' ')}</span>}
            </div>
          </li>)}</ul>}
    </section>;
  }
  if (!profile) return null;
  return <form className="max-w-xl space-y-4 rounded-xl border border-[#b7b2b3]/60 bg-white p-6" onSubmit={async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    const result = await apiRequest<Profile>('/api/customers/me', {
      method: 'PATCH', body: JSON.stringify({ name: profile.name, email: profile.email }),
    });
    setSaving(false);
    if (!result.ok || !result.data) {
      setError(result.error ?? 'Unable to save profile.');
      return;
    }
    setProfile(result.data);
    setSaved(true);
    await refreshMe();
  }}>
    <div>
      <h2 className="font-display text-xl font-semibold text-[#0d416b]">Profile details</h2>
      <p className="mt-1 text-sm text-[#232527]/65">Update your account information.</p>
    </div>
    {error && <p role="alert" className="text-sm text-[#ef4048]">{error}</p>}
    {saved && <p role="status" className="text-sm text-[#0d416b]">Profile saved.</p>}
    <label className="block text-sm font-medium text-[#232527]">Name<input required value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className="mt-2 w-full rounded-lg border border-[#b7b2b3]/70 px-3 py-2.5 font-normal" /></label>
    <label className="block text-sm font-medium text-[#232527]">Email<input required type="email" value={profile.email ?? ''} onChange={(e) => setProfile({ ...profile, email: e.target.value })} className="mt-2 w-full rounded-lg border border-[#b7b2b3]/70 px-3 py-2.5 font-normal" /></label>
    <button type="submit" disabled={saving} className="rounded-lg bg-[#0d416b] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#232527] disabled:opacity-50">{saving ? 'Saving...' : 'Save Profile'}</button>
  </form>;
}
