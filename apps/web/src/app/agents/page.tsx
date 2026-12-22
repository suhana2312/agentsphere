'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Agent {
  id: string;
  name: string;
  description: string;
  status: string;
  model_name: string;
  max_steps: number;
  max_tool_calls: number;
  max_execution_usd: string;
}

export default function AgentsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('Answer accurately using authorized knowledge only.');
  const [modelName, setModelName] = useState('mock-gpt-4o-mini');
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [testPrompt, setTestPrompt] = useState('');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: agents, isLoading } = useQuery({
    queryKey: ['agents'],
    queryFn: () => apiFetch<Agent[]>('/agents'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/agents', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          systemInstructions: instructions,
          modelName,
        }),
      }),
    onSuccess: () => {
      setName('');
      setDescription('');
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['agents'] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/agents/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agents'] }),
  });

  const testMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ content: string; total_tokens: number; estimated_cost_usd: number }>(
        `/agents/${id}/test`,
        {
          method: 'POST',
          body: JSON.stringify({ prompt: testPrompt }),
        }
      ),
    onSuccess: (res) => {
      setErrorMsg(null);
      setTestResult(`${res.content}\n\n(Tokens: ${res.total_tokens}, Cost: $${res.estimated_cost_usd})`);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Agent Builder</h1>

        {errorMsg && (
          <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-lg text-sm">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <h2 className="font-semibold text-slate-800">Create New Agent</h2>
            <div>
              <label className="block text-xs font-medium text-slate-600">Agent Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Support Triage Agent"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Description</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Model</label>
              <select
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="mock-gpt-4o-mini">mock-gpt-4o-mini</option>
                <option value="gpt-4o-mini">gpt-4o-mini</option>
                <option value="gemini-2.5-flash">gemini-2.5-flash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">System Instructions</label>
              <textarea
                required
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium"
            >
              {createMutation.isPending ? 'Creating...' : 'Create Agent'}
            </button>
          </form>

          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="font-semibold text-slate-800 mb-3">Organization Agents</h2>
              {isLoading ? (
                <div className="text-sm text-slate-500">Loading agents...</div>
              ) : !agents?.length ? (
                <div className="text-sm text-slate-500">No agents created yet.</div>
              ) : (
                <div className="space-y-3">
                  {agents.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border rounded-lg p-3"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{a.name}</div>
                        <div className="text-xs text-slate-500">
                          {a.model_name} • Max Steps: {a.max_steps} • Limit: ${a.max_execution_usd}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedAgentId(a.id)}
                          className="px-3 py-1.5 text-xs bg-indigo-50 text-indigo-700 rounded hover:bg-indigo-100"
                        >
                          Test Playground
                        </button>
                        <button
                          type="button"
                          onClick={() => archiveMutation.mutate(a.id)}
                          className="px-3 py-1.5 text-xs bg-slate-100 text-slate-700 rounded hover:bg-slate-200"
                        >
                          Archive
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {selectedAgentId && (
              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                <h2 className="font-semibold text-slate-800">Agent Testing Playground</h2>
                <textarea
                  rows={2}
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  placeholder="Enter a test message for the selected agent..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => testMutation.mutate(selectedAgentId)}
                  disabled={testMutation.isPending || !testPrompt.trim()}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {testMutation.isPending ? 'Running...' : 'Run Test'}
                </button>
                {testResult && (
                  <pre className="bg-slate-900 text-slate-100 p-3 rounded-lg text-xs whitespace-pre-wrap">
                    {testResult}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
