'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Execution {
  id: string;
  status: string;
  workflow_name: string | null;
  agent_name: string | null;
  correlation_id: string;
  step_count: number;
  total_tokens: number;
  estimated_cost_usd: string;
  created_at: string;
}

interface ExecutionDetail extends Execution {
  steps: Array<{
    id: string;
    step_index: number;
    node_key: string;
    node_type: string;
    status: string;
    tokens_used: number;
    latency_ms: number;
  }>;
}

export default function ExecutionsPage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data: executions } = useQuery({
    queryKey: ['executions'],
    queryFn: () => apiFetch<Execution[]>('/executions'),
    refetchInterval: 4000,
  });

  const { data: detail } = useQuery({
    queryKey: ['execution-detail', selectedId],
    queryFn: () => apiFetch<ExecutionDetail>(`/executions/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const cancelExec = useMutation({
    mutationFn: (id: string) => apiFetch(`/executions/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['executions'] }),
  });

  const retryExec = useMutation({
    mutationFn: (id: string) => apiFetch(`/executions/${id}/retry`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['executions'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Execution Dashboard &amp; Traces</h1>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-semibold">Recent Executions</h2>
            {!executions?.length ? (
              <div className="text-sm text-slate-500">No executions yet.</div>
            ) : (
              executions.map((ex) => (
                <div key={ex.id} className="border rounded-lg p-3 text-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{ex.workflow_name || ex.agent_name || 'Execution'}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 font-medium">{ex.status}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    Steps: {ex.step_count} • Tokens: {ex.total_tokens} • Cost: ${Number(ex.estimated_cost_usd).toFixed(4)}
                  </div>
                  <div className="text-[11px] text-slate-400">Corr: {ex.correlation_id}</div>
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => setSelectedId(ex.id)} className="px-2.5 py-1 text-xs bg-indigo-50 text-indigo-700 rounded">
                      Inspect Trace
                    </button>
                    {['PENDING', 'RUNNING', 'AWAITING_APPROVAL'].includes(ex.status) && (
                      <button onClick={() => cancelExec.mutate(ex.id)} className="px-2.5 py-1 text-xs bg-rose-50 text-rose-700 rounded">
                        Cancel
                      </button>
                    )}
                    {['FAILED', 'TIMED_OUT'].includes(ex.status) && (
                      <button onClick={() => retryExec.mutate(ex.id)} className="px-2.5 py-1 text-xs bg-amber-50 text-amber-700 rounded">
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-semibold">Step-by-Step Trace</h2>
            {!detail ? (
              <div className="text-sm text-slate-500">Select an execution to inspect its trace.</div>
            ) : (
              <div className="space-y-2">
                {detail.steps.map((s) => (
                  <div key={s.id} className="border rounded p-2.5 text-xs">
                    <div className="font-semibold">
                      Step {s.step_index}: {s.node_key} ({s.node_type}) — {s.status}
                    </div>
                    <div className="text-slate-500">Tokens: {s.tokens_used} • Latency: {s.latency_ms}ms</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
