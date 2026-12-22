'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Workflow {
  id: string;
  name: string;
  description: string;
  version_number: number;
  version_status: string;
  is_valid: boolean;
}

export default function WorkflowsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [queryInput, setQueryInput] = useState('Check SLA response time');
  const [msg, setMsg] = useState<string | null>(null);

  const { data: workflows } = useQuery({
    queryKey: ['workflows'],
    queryFn: () => apiFetch<Workflow[]>('/workflows'),
  });

  const createWorkflow = useMutation({
    mutationFn: () =>
      apiFetch('/workflows', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: 'Structured multi-step AI workflow',
          nodes: [
            { nodeKey: 'start', nodeType: 'START', label: 'Start', positionX: 100, positionY: 100 },
            { nodeKey: 'retrieve', nodeType: 'KNOWLEDGE_RETRIEVAL', label: 'Retrieve Context', positionX: 300, positionY: 100 },
            { nodeKey: 'llm', nodeType: 'MODEL_INVOCATION', label: 'Invoke Model', positionX: 500, positionY: 100 },
            { nodeKey: 'end', nodeType: 'END', label: 'End', positionX: 700, positionY: 100 },
          ],
          edges: [
            { sourceNodeKey: 'start', targetNodeKey: 'retrieve' },
            { sourceNodeKey: 'retrieve', targetNodeKey: 'llm' },
            { sourceNodeKey: 'llm', targetNodeKey: 'end' },
          ],
        }),
      }),
    onSuccess: () => {
      setName('');
      setMsg('Workflow created & validated.');
      qc.invalidateQueries({ queryKey: ['workflows'] });
    },
  });

  const publishWf = useMutation({
    mutationFn: (id: string) => apiFetch(`/workflows/${id}/publish`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['workflows'] }),
  });

  const runWf = useMutation({
    mutationFn: (workflowId: string) =>
      apiFetch('/executions', {
        method: 'POST',
        body: JSON.stringify({ workflowId, input: { query: queryInput } }),
      }),
    onSuccess: () => setMsg('Execution queued! Check the Executions tab for live trace.'),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Workflow Builder</h1>
        {msg && <div className="bg-indigo-50 border border-indigo-200 text-indigo-800 p-3 rounded-lg text-sm">{msg}</div>}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            createWorkflow.mutate();
          }}
          className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row gap-3"
        >
          <input
            required
            placeholder="New workflow name (Start -> Retrieve -> Model -> End)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium">
            Create &amp; Validate Workflow
          </button>
        </form>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-800">Workflows</h2>
            <input
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Execution input query"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:w-72"
            />
          </div>
          {workflows?.map((w) => (
            <div key={w.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border rounded-lg p-3">
              <div>
                <div className="font-medium">{w.name}</div>
                <div className="text-xs text-slate-500">
                  v{w.version_number} • {w.version_status} • Graph Valid: {w.is_valid ? 'Yes' : 'No'}
                </div>
              </div>
              <div className="flex gap-2">
                {w.version_status === 'DRAFT' && (
                  <button
                    onClick={() => publishWf.mutate(w.id)}
                    className="px-3 py-1.5 text-xs bg-emerald-600 text-white rounded"
                  >
                    Publish
                  </button>
                )}
                <button
                  onClick={() => runWf.mutate(w.id)}
                  className="px-3 py-1.5 text-xs bg-indigo-600 text-white rounded"
                >
                  Run Workflow
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
