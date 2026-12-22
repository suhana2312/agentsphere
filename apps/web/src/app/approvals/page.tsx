'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Approval {
  id: string;
  proposed_action: string;
  proposed_params_json: Record<string, unknown>;
  status: string;
  tool_name: string | null;
  decided_by_name: string | null;
  created_at: string;
}

export default function ApprovalsPage() {
  const qc = useQueryClient();
  const { data: approvals } = useQuery({
    queryKey: ['approvals'],
    queryFn: () => apiFetch<Approval[]>('/approvals'),
  });

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiFetch(`/approvals/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason: `Decided via Approval Center (${decision})` }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['approvals'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Human Approval Center</h1>
        <div className="space-y-3">
          {!approvals?.length ? (
            <div className="bg-white rounded-xl border border-slate-200 p-6 text-sm text-slate-500">
              No approval requests found.
            </div>
          ) : (
            approvals.map((a) => (
              <div key={a.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{a.proposed_action}</span>
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 font-medium">{a.status}</span>
                </div>
                <pre className="bg-slate-50 p-2 rounded text-xs">{JSON.stringify(a.proposed_params_json, null, 2)}</pre>
                {a.decided_by_name && (
                  <div className="text-xs text-slate-500">Decided by: {a.decided_by_name}</div>
                )}
                {a.status === 'PENDING' && (
                  <div className="flex gap-2 pt-2">
                    <button
                      onClick={() => decide.mutate({ id: a.id, decision: 'APPROVED' })}
                      className="px-3 py-1.5 text-xs bg-emerald-600 text-white rounded"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => decide.mutate({ id: a.id, decision: 'REJECTED' })}
                      className="px-3 py-1.5 text-xs bg-rose-600 text-white rounded"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
