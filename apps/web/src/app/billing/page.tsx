'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Plan {
  id: string;
  code: string;
  name: string;
  monthly_price_usd: string;
  max_monthly_tokens: string;
  max_monthly_spend_usd: string;
}

interface Invoice {
  id: string;
  plan_name: string;
  total_amount_usd: string;
  status: string;
  created_at: string;
}

export default function BillingPage() {
  const qc = useQueryClient();
  const { data: plans } = useQuery({
    queryKey: ['billing-plans'],
    queryFn: () => apiFetch<Plan[]>('/usage/billing/plans'),
  });
  const { data: invoices } = useQuery({
    queryKey: ['billing-invoices'],
    queryFn: () => apiFetch<Invoice[]>('/usage/billing/invoices'),
  });

  const simulate = useMutation({
    mutationFn: (planCode: string) =>
      apiFetch('/usage/billing/simulate-plan', {
        method: 'POST',
        body: JSON.stringify({ planCode }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['billing-invoices'] });
      qc.invalidateQueries({ queryKey: ['usage-summary'] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Subscription &amp; Billing Simulation</h1>
          <p className="text-sm text-slate-500">Simulated SaaS billing only — no real payment processing.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans?.map((p) => (
            <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="font-bold text-lg">{p.name}</div>
              <div className="text-2xl font-bold text-indigo-600">${p.monthly_price_usd}/mo</div>
              <div className="text-xs text-slate-500">
                Tokens/mo: {p.max_monthly_tokens} • Spend Cap: ${p.max_monthly_spend_usd}
              </div>
              <button
                onClick={() => simulate.mutate(p.code)}
                className="w-full py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium"
              >
                Simulate Switch to {p.name}
              </button>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
          <h2 className="font-semibold">Simulated Billing Statements</h2>
          {invoices?.map((inv) => (
            <div key={inv.id} className="flex justify-between text-sm border-b py-2">
              <span>{inv.plan_name} ({inv.status})</span>
              <span className="font-semibold">${Number(inv.total_amount_usd).toFixed(2)}</span>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
