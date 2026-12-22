'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface AuditRow {
  id: string;
  action: string;
  actor_email: string | null;
  actor_role: string | null;
  resource_type: string;
  status: string;
  correlation_id: string;
  created_at: string;
}

export default function AuditPage() {
  const [actionFilter, setActionFilter] = useState('');
  const { data: logs, isLoading } = useQuery({
    queryKey: ['audit-logs', actionFilter],
    queryFn: () =>
      apiFetch<AuditRow[]>(
        `/audit-logs${actionFilter ? `?action=${encodeURIComponent(actionFilter)}` : ''}`
      ),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900">Audit &amp; Security Logs</h1>
          <input
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action (e.g. AUTH, PROMPT, APPROVAL)..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:w-80"
          />
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          {isLoading ? (
            <div className="p-5 text-sm text-slate-500">Loading audit logs...</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b text-slate-600 uppercase">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Actor</th>
                  <th className="p-3">Resource</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Correlation ID</th>
                </tr>
              </thead>
              <tbody>
                {logs?.map((l) => (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="p-3 whitespace-nowrap">{new Date(l.created_at).toLocaleString()}</td>
                    <td className="p-3 font-semibold">{l.action}</td>
                    <td className="p-3">{l.actor_email || 'system'} ({l.actor_role || '-'})</td>
                    <td className="p-3">{l.resource_type}</td>
                    <td className="p-3">{l.status}</td>
                    <td className="p-3 font-mono">{l.correlation_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </AppShell>
  );
}
