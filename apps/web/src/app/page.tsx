'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface UsageSummary {
  quota: {
    used_tokens_month: string;
    monthly_token_limit: string;
    used_spend_month_usd: string;
    monthly_spend_limit_usd: string;
  } | null;
  utilizationPct: number;
  alertTriggered: boolean;
  executions: {
    total_executions: number;
    completed: number;
    failed: number;
    awaiting_approval: number;
  };
  counts: {
    total_agents: number;
    total_workflows: number;
    pending_approvals: number;
  };
}

export default function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['usage-summary'],
    queryFn: () => apiFetch<UsageSummary>('/usage/summary'),
  });

  const { data: providers } = useQuery({
    queryKey: ['providers'],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; health_status: string; default_model: string }>>(
        '/providers'
      ),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Platform Overview</h1>
          <p className="text-sm text-slate-500">
            Real-time metrics backed by PostgreSQL tenant records.
          </p>
        </div>

        {isLoading && <div className="text-sm text-slate-500">Loading dashboard metrics...</div>}
        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-lg text-sm">
            {(error as Error).message}
          </div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard label="Total Agents" value={data.counts.total_agents} />
              <MetricCard label="Active Workflows" value={data.counts.total_workflows} />
              <MetricCard
                label="Executions (Done / Failed)"
                value={`${data.executions.total_executions} (${data.executions.completed} / ${data.executions.failed})`}
              />
              <MetricCard label="Pending Approvals" value={data.counts.pending_approvals} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                <h2 className="font-semibold text-slate-800">Monthly Quota &amp; Spend</h2>
                <div className="text-sm text-slate-600">
                  Tokens: {data.quota?.used_tokens_month ?? 0} / {data.quota?.monthly_token_limit ?? 0} ({data.utilizationPct}%)
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2.5">
                  <div
                    className={`h-2.5 rounded-full ${data.alertTriggered ? 'bg-amber-500' : 'bg-indigo-600'}`}
                    style={{ width: `${Math.min(100, data.utilizationPct)}%` }}
                  />
                </div>
                <div className="text-sm text-slate-600 pt-1">
                  Estimated Spend: ${Number(data.quota?.used_spend_month_usd ?? 0).toFixed(4)} / $
                  {Number(data.quota?.monthly_spend_limit_usd ?? 0).toFixed(2)}
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                <h2 className="font-semibold text-slate-800">Model Provider Health</h2>
                {providers && providers.length > 0 ? (
                  <ul className="space-y-2 text-sm">
                    {providers.map((p) => (
                      <li key={p.id} className="flex items-center justify-between border-b pb-1.5 last:border-0">
                        <span>
                          {p.name} <span className="text-slate-400">({p.default_model})</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-medium ${
                            p.health_status === 'HEALTHY'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {p.health_status}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-sm text-slate-500">No providers configured.</div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function MetricCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5">
      <div className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-2xl font-bold text-slate-900 mt-1">{value}</div>
    </div>
  );
}
