'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bot,
  CheckSquare,
  CreditCard,
  Database,
  FileCode2,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldAlert,
  Users,
  Wrench,
  X,
  BarChart3,
} from 'lucide-react';
import { apiFetch, clearTokens, getToken, setTokens } from '@/lib/api';

interface MeData {
  user: {
    id: string;
    email: string;
    full_name: string;
    activeTenantId: string;
    activeTenantName: string;
    role: string;
  };
  memberships: Array<{
    tenant_id: string;
    tenant_name: string;
    role_code: string;
  }>;
}

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/agents', label: 'Agent Builder', icon: Bot },
  { href: '/prompts', label: 'Prompt Editor', icon: FileCode2 },
  { href: '/workflows', label: 'Workflow Builder', icon: GitBranch },
  { href: '/knowledge', label: 'Knowledge Base', icon: Database },
  { href: '/tools', label: 'Tool Registry', icon: Wrench },
  { href: '/executions', label: 'Executions', icon: Activity },
  { href: '/approvals', label: 'Approvals', icon: CheckSquare },
  { href: '/usage', label: 'Usage & Quotas', icon: BarChart3 },
  { href: '/providers', label: 'Providers', icon: KeyRound },
  { href: '/team', label: 'Team & Keys', icon: Users },
  { href: '/billing', label: 'Billing Sim', icon: CreditCard },
  { href: '/audit', label: 'Audit Logs', icon: ShieldAlert },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const { data: me, isLoading, isError } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch<MeData>('/auth/me'),
    enabled: typeof window !== 'undefined' && Boolean(getToken()),
  });

  if (typeof window !== 'undefined' && !getToken()) {
    router.replace('/login');
    return null;
  }

  if (isError) {
    clearTokens();
    router.replace('/login');
    return null;
  }

  async function handleLogout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearTokens();
    router.replace('/login');
  }

  async function handleSwitchTenant(tenantId: string) {
    const res = await apiFetch<{ accessToken: string }>('/auth/switch-tenant', {
      method: 'POST',
      body: JSON.stringify({ tenantId }),
    });
    setTokens(res.accessToken);
    window.location.reload();
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-slate-900 text-slate-100 border-r border-slate-800">
        <div className="h-16 flex items-center px-5 border-b border-slate-800">
          <span className="text-lg font-bold tracking-tight text-white">
            Agent<span className="text-indigo-400">Sphere</span>
          </span>
        </div>
        <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-4 border-t border-slate-800 text-xs">
          {isLoading ? (
            <div className="text-slate-400">Loading session...</div>
          ) : me ? (
            <div className="space-y-2">
              <div className="font-medium text-white truncate">{me.user.full_name}</div>
              <div className="text-indigo-300 uppercase tracking-wider text-[11px]">
                Role: {me.user.role.replace('_', ' ')}
              </div>
              {me.memberships.length > 1 ? (
                <select
                  aria-label="Select Organization"
                  value={me.user.activeTenantId}
                  onChange={(e) => handleSwitchTenant(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200"
                >
                  {me.memberships.map((m) => (
                    <option key={m.tenant_id} value={m.tenant_id}>
                      {m.tenant_name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-slate-400 truncate">{me.user.activeTenantName}</div>
              )}
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 mt-2 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          ) : null}
        </div>
      </aside>

      {/* Mobile Header + Drawer */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden h-14 bg-slate-900 text-white flex items-center justify-between px-4">
          <span className="font-bold">AgentSphere</span>
          <button
            type="button"
            aria-label="Toggle Menu"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="p-2 rounded hover:bg-slate-800"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>

        {mobileOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="lg:hidden bg-slate-900 text-slate-100 px-3 py-3 space-y-1 border-b border-slate-800"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-3 px-3 py-2 rounded text-sm hover:bg-slate-800"
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded text-sm text-rose-300 hover:bg-slate-800"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </nav>
        )}

        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
