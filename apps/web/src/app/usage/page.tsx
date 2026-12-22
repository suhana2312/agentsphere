'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface UsageSummary {
  quota: {
    daily_token_limit: string;
    monthly_token_limit: string;
    daily_spend_limit_usd: string;
    monthly_spend_limit_usd: string;
    used_tokens_today: string;
    used_tokens_month: string;
    used_spend_today_usd: string;
    used_spend_month_usd: string;
  } | null;
  byAgent: Array<{ agent_name: string; total_tokens: string; total_cost_usd: string }>;
  byProvider: Array<{ provider_type: string; total_tokens: string; total_cost_usd: string }>;
}

export default function UsagePage() {
  const qc = useQueryClient();
  const [dailyTokenLimit, setDailyTokenLimit] = useState('500000');
  const [dailySpendLimit, setDailySpendLimit] = useState('25');

  const { data } = useQuery({
    queryKey: ['usage-summary'],
    queryFn: () => apiFetch<UsageSummary>('/usage/summary'),
  });

  const updateQuota = useMutation({
    mutationFn: () =>
      apiFetch('/usage/quotas', {
        method: 'PUT',
        body: JSON.stringify({
          dailyTokenLimit: Number(dailyTokenLimit),
          dailySpendLimitUsd: Number(dailySpendLimit),
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usage-summary'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Usage &amp; Spending Controls</h1>

        {data?.quota && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div>
              <div className="font-semibold mb-2">Current Consumption</div>
              <div>Today Tokens: {data.quota.used_tokens_today} / {data.quota.daily_token_limit}</div>
              <div>Month Tokens: {data.quota.used_tokens_month} / {data.quota.monthly_token_limit}</div>
              <div>Today Spend: ${Number(data.quota.used_spend_today_usd).toFixed(4)} / ${Number(data.quota.daily_spend_limit_usd).toFixed(2)}</div>
            </div>
            <div className="space-y-2">
              <div className="font-semibold">Update Limits</div>
              <div className="flex gap-2">
                <input value={dailyTokenLimit} onChange={(e) => setDailyTokenLimit(e.target.value)} className="border rounded px-2 py-1 text-sm w-32" placeholder="Daily tokens" />
                <input value={dailySpendLimit} onChange={(e) => setDailySpendLimit(e.target.value)} className="border rounded px-2 py-1 text-sm w-24" placeholder="Daily USD" />
                <button onClick={() => updateQuota.mutate()} className="px-3 py-1 bg-indigo-600 text-white rounded text-xs">
                  Save
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold mb-2">Usage by Agent</h2>
            {!data?.byAgent.length ? (
              <div className="text-sm text-slate-500">No usage records yet.</div>
            ) : (
              data.byAgent.map((a, i) => (
                <div key={i} className="flex justify-between text-sm border-b py-1.5">
                  <span>{a.agent_name}</span>
                  <span>{a.total_tokens} tok (${Number(a.total_cost_usd).toFixed(4)})</span>
                </div>
              ))
            )}
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold mb-2">Usage by Provider</h2>
            {!data?.byProvider.length ? (
              <div className="text-sm text-slate-500">No usage records yet.</div>
            ) : (
              data.byProvider.map((p, i) => (
                <div key={i} className="flex justify-between text-sm border-b py-1.5">
                  <span>{p.provider_type}</span>
                  <span>{p.total_tokens} tok (${Number(p.total_cost_usd).toFixed(4)})</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
