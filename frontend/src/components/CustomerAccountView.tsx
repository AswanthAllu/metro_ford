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

  if (loading) return <p role="status">Loading...</p>;
  if (error && (view === 'history' || !profile)) return <p role="alert">{error}</p>;
  if (view === 'history') {
    return <section className="rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold">Service History</h2>
      {history.length === 0 ? <p className="mt-4 text-sm text-slate-500">No service history yet.</p> :
        <ul className="mt-4 divide-y divide-slate-100">{history.map((item) =>
          <li key={item.booking_id} className="py-3 text-sm">
            <span className="font-medium">{new Date(item.booking_date).toLocaleDateString()}</span>
            <span className="ml-3 text-slate-600">Booking: {item.booking_status.replaceAll('_', ' ')}</span>
            {item.service_order_status && <span className="ml-3 text-slate-600">Service: {item.service_order_status.replaceAll('_', ' ')}</span>}
          </li>)}</ul>}
    </section>;
  }
  if (!profile) return null;
  return <form className="max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-6" onSubmit={async (event) => {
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
    <h2 className="text-lg font-semibold">Profile</h2>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {saved && <p role="status" className="text-sm text-emerald-700">Profile saved.</p>}
    <label className="block text-sm">Name<input required value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" /></label>
    <label className="block text-sm">Email<input required type="email" value={profile.email ?? ''} onChange={(e) => setProfile({ ...profile, email: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" /></label>
    <button type="submit" disabled={saving} className="rounded-md bg-[#007fb2] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{saving ? 'Saving...' : 'Save Profile'}</button>
  </form>;
}
