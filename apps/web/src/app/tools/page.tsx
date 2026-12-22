'use client';

import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Tool {
  id: string;
  name: string;
  description: string;
  tool_type: string;
  requires_approval: boolean;
  version_number: number;
}

export default function ToolsPage() {
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const { data: tools } = useQuery({
    queryKey: ['tools'],
    queryFn: () => apiFetch<Tool[]>('/tools'),
  });

  const testTool = useMutation({
    mutationFn: (tool: Tool) =>
      apiFetch(`/tools/${tool.id}/test`, {
        method: 'POST',
        body: JSON.stringify({
          arguments:
            tool.tool_type === 'SANDBOX_TICKET'
              ? { title: 'Sandbox Test Ticket', description: 'Verified via Tool Registry UI', priority: 'MEDIUM' }
              : { title: 'Sandbox Task', query: 'SLA' },
        }),
      }),
    onSuccess: (res) => setTestOutput(JSON.stringify(res, null, 2)),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Tool Registry</h1>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tools?.map((t) => (
            <div key={t.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">{t.name}</span>
                <span className={`text-xs px-2 py-0.5 rounded ${t.requires_approval ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
                  {t.requires_approval ? 'Approval Required' : 'Auto-Allowed'}
                </span>
              </div>
              <p className="text-xs text-slate-600">{t.description}</p>
              <div className="text-xs text-slate-400">Type: {t.tool_type} • Schema v{t.version_number}</div>
              <button
                onClick={() => testTool.mutate(t)}
                className="mt-2 px-3 py-1.5 text-xs bg-indigo-50 text-indigo-700 rounded hover:bg-indigo-100"
              >
                Test in Sandbox
              </button>
            </div>
          ))}
        </div>
        {testOutput && (
          <pre className="bg-slate-900 text-slate-100 p-4 rounded-xl text-xs overflow-x-auto">
            {testOutput}
          </pre>
        )}
      </div>
    </AppShell>
  );
}
