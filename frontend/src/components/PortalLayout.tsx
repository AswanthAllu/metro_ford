import { CalendarCheck2, History, LayoutDashboard, LogOut, Menu, MessageSquare, Package, Shield, UserCircle, Users, Wrench, X } from 'lucide-react';
import { useState } from 'react';
import type { AuthUser } from '../context/AuthContext';
import { portalPath, type Portal } from '../portalRoutes';
import type { NavSection } from '../types/dealer';

const icons = {
  dashboard: LayoutDashboard, bookings: CalendarCheck2, customers: Users, workshop: Wrench,
  inventory: Package, assistant: MessageSquare, staff_chat: MessageSquare, admin: Shield,
  parts_requests: Package,
  history: History, profile: UserCircle,
};

export function PortalLayout({ portal, user, section, onNavigate, onLogout, children }: {
  portal: Portal;
  user: AuthUser;
  section: NavSection | null;
  onNavigate: (section: NavSection) => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const items = portal.sections.filter((item) => !item.permission || user.permissions.includes(item.permission));
  const sidebar = (
    <div className="flex h-full flex-col bg-white">
      <div className="bg-[#232527] px-5 py-5 text-white">
        <div className="font-display text-lg font-semibold">Metro Ford Service</div>
        <div className="mt-1 text-sm text-sky-300">{portal.title}</div>
      </div>
      <div className="border-b border-slate-200 px-5 py-4">
        <div className="font-semibold text-slate-800">{user.fullName}</div>
        <div className="text-sm text-slate-500">{portal.title}</div>
      </div>
      <nav aria-label={`${portal.title} navigation`} className="flex-1 space-y-1 px-3 py-4">
        {items.map((item) => {
          const Icon = icons[item.id];
          return (
            <a key={item.id} href={portalPath(portal, item.id)} aria-current={section === item.id ? 'page' : undefined}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onNavigate(item.id);
                setOpen(false);
              }}
              className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium ${section === item.id ? 'bg-[#e6f6fc] text-[#0077a8]' : 'text-slate-600 hover:bg-slate-100'}`}>
              <Icon className="h-4 w-4" />{item.label}
            </a>
          );
        })}
      </nav>
      <button type="button" onClick={onLogout} className="m-4 flex items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
        <LogOut className="h-4 w-4" /> Sign Out
      </button>
    </div>
  );
  return (
    <div className="min-h-screen bg-[#F3F5F7] text-[#232527] lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 lg:sticky lg:top-0 lg:block lg:h-screen">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 max-w-[85vw]" onClick={(event) => event.stopPropagation()}>
            <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="absolute left-52 top-4 text-white"><X /></button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <header className="flex min-h-16 items-center gap-4 border-b border-slate-200 bg-white px-4 sm:px-8">
          <button type="button" aria-label="Open navigation" onClick={() => setOpen(true)} className="lg:hidden"><Menu /></button>
          <div>
            <div className="text-xs font-medium text-[#0077a8]">{portal.title}</div>
            <h1 className="font-display text-lg font-semibold">{items.find((item) => item.id === section)?.label ?? 'Access denied'}</h1>
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
