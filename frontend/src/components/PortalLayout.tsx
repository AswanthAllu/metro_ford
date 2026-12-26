import { Bot, CalendarCheck2, ChevronRight, History, LayoutDashboard, LogOut, Menu, MessageSquare, Package, Shield, UserCircle, Users, Wrench, X } from 'lucide-react';
import { useState } from 'react';
import type { AuthUser } from '../context/AuthContext';
import { portalPath, type Portal } from '../portalRoutes';
import type { NavSection } from '../types/dealer';
import { FordLogo } from './ui/FordLogo';

const icons = {
  dashboard: LayoutDashboard, bookings: CalendarCheck2, customers: Users, workshop: Wrench,
  inventory: Package, assistant: MessageSquare, staff_chat: MessageSquare, admin: Shield,
  parts_requests: Package,
  history: History, profile: UserCircle,
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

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
  const currentLabel = items.find((item) => item.id === section)?.label ?? 'Access denied';
  const initials = getInitials(user.fullName);
  const assistant = user.permissions.includes('assistant.use') ? items.find((item) => item.id === 'assistant') : undefined;

  const sidebar = (
    <div className="flex h-full flex-col bg-[#0d416b] text-white">
      <div className="px-6 py-6 border-b border-white/10 flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10">
          <FordLogo className="w-9 h-4" />
        </div>
        <div className="min-w-0">
          <div className="font-display text-base font-bold tracking-wide leading-none text-white truncate">METRO FORD</div>
          <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/70 truncate">
            Service workspace
          </div>
        </div>
      </div>

      <div className="mx-4 mt-6 rounded-xl border border-white/10 bg-white/5 px-4 py-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">Your workspace</p>
        <div className="min-w-0">
          <div className="mt-1.5 font-display text-sm font-semibold text-white truncate">{portal.title}</div>
          <div className="mt-0.5 text-xs text-white/65 truncate">{user.fullName}</div>
        </div>
      </div>

      <nav aria-label={`${portal.title} navigation`} className="flex-1 space-y-1 px-3 py-6 overflow-y-auto">
        <p className="px-3 pb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/50">Navigation</p>
        {items.map((item) => {
          const Icon = icons[item.id];
          const isActive = section === item.id;
          return (
            <a
              key={item.id}
              href={portalPath(portal, item.id)}
              aria-current={isActive ? 'page' : undefined}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onNavigate(item.id);
                setOpen(false);
              }}
              className={`group flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-white text-[#0d416b] shadow-sm'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-[#0d416b]' : 'text-white/60 group-hover:text-white'}`} />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {isActive && <ChevronRight className="h-4 w-4 shrink-0 text-[#0d416b]" aria-hidden="true" />}
            </a>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-white/75 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="mfs-portal min-h-screen bg-[#f5f6f7] text-[#232527] lg:flex">
      <aside className="hidden w-64 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebar}
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 bg-[#232527]/55 backdrop-blur-[1px] lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 max-w-[85vw] shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setOpen(false)}
              className="absolute left-52 top-5 p-1 text-white/80 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="min-w-0 flex-1 flex flex-col">
        <header className="sticky top-0 z-30 flex min-h-20 items-center justify-between gap-4 border-b border-[#b7b2b3]/30 bg-white/95 backdrop-blur-sm px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              aria-expanded={open}
              onClick={() => setOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-[#232527] hover:bg-[#b7b2b3]/20"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="hidden sm:block text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0d416b]">{portal.title}</p>
              <h1 className="font-display text-xl font-semibold text-[#232527] truncate">{currentLabel}</h1>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2.5 shrink-0">
            <div className="leading-tight text-right">
              <div className="text-xs font-semibold text-[#232527] max-w-[160px] truncate">{user.fullName}</div>
              <div className="text-[11px] text-[#8c8c8c] truncate">{portal.title}</div>
            </div>
            <span className="h-10 w-10 rounded-xl bg-[#0d416b] text-white text-xs font-semibold flex items-center justify-center">
              {initials}
            </span>
          </div>
        </header>
        <main className={`mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-8 sm:py-8 mfs-page-enter ${assistant && section !== 'assistant' ? 'pb-24 sm:pb-24' : ''}`}>{children}</main>
      </div>
      {assistant && section !== 'assistant' && !open && (
        <a
          href={portalPath(portal, 'assistant')}
          aria-label={`Open ${assistant.label}`}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onNavigate('assistant');
          }}
          className="fixed bottom-5 right-5 z-40 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#0d416b] text-white shadow-lg transition-colors hover:bg-[#232527]"
        >
          <Bot className="h-5 w-5" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
