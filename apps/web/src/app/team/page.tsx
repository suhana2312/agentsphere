'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Member {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  role_code: string;
}

interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  revoked_at: string | null;
}

export default function TeamPage() {
  const qc = useQueryClient();
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState('ai_builder');
  const [keyName, setKeyName] = useState('');
  const [newRawKey, setNewRawKey] = useState<string | null>(null);

  const { data: members } = useQuery({
    queryKey: ['team-members'],
    queryFn: () => apiFetch<Member[]>('/tenants/members'),
  });

  const { data: apiKeys } = useQuery({
    queryKey: ['api-keys'],
    queryFn: () => apiFetch<ApiKey[]>('/tenants/api-keys'),
  });

  const invite = useMutation({
    mutationFn: () =>
      apiFetch('/tenants/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, fullName: inviteName, roleCode: inviteRole }),
      }),
    onSuccess: () => {
      setInviteEmail('');
      setInviteName('');
      qc.invalidateQueries({ queryKey: ['team-members'] });
    },
  });

  const createKey = useMutation({
    mutationFn: () =>
      apiFetch<{ rawKey: string }>('/tenants/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName, scopes: ['agents:read', 'executions:run'] }),
      }),
    onSuccess: (res) => {
      setKeyName('');
      setNewRawKey(res.rawKey);
      qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
  });

  const revokeKey = useMutation({
    mutationFn: (id: string) => apiFetch(`/tenants/api-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Team &amp; Scoped API Keys</h1>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-semibold">Members</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                invite.mutate();
              }}
              className="flex flex-col gap-2"
            >
              <input required placeholder="Email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} className="border rounded px-3 py-1.5 text-sm" />
              <input required placeholder="Full Name" value={inviteName} onChange={(e) => setInviteName(e.target.value)} className="border rounded px-3 py-1.5 text-sm" />
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="border rounded px-3 py-1.5 text-sm">
                <option value="org_owner">org_owner</option>
                <option value="ai_builder">ai_builder</option>
                <option value="workflow_operator">workflow_operator</option>
                <option value="auditor">auditor</option>
              </select>
              <button type="submit" className="bg-indigo-600 text-white rounded py-1.5 text-sm">Invite User</button>
            </form>
            <div className="space-y-2 text-sm">
              {members?.map((m) => (
                <div key={m.id} className="flex justify-between border-b pb-1.5">
                  <div>
                    <div className="font-medium">{m.full_name}</div>
                    <div className="text-xs text-slate-500">{m.email}</div>
                  </div>
                  <span className="text-xs bg-slate-100 px-2 py-0.5 rounded self-center">{m.role_code}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-semibold">Scoped API Keys</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createKey.mutate();
              }}
              className="flex gap-2"
            >
              <input required placeholder="Key name" value={keyName} onChange={(e) => setKeyName(e.target.value)} className="flex-1 border rounded px-3 py-1.5 text-sm" />
              <button type="submit" className="bg-indigo-600 text-white rounded px-3 py-1.5 text-sm">Generate</button>
            </form>
            {newRawKey && (
              <div className="bg-amber-50 border border-amber-200 p-3 rounded text-xs break-all">
                Copy now (shown once): <code>{newRawKey}</code>
              </div>
            )}
            <div className="space-y-2 text-sm">
              {apiKeys?.map((k) => (
                <div key={k.id} className="flex justify-between items-center border-b pb-1.5">
                  <div>
                    <div className="font-medium">{k.name}</div>
                    <div className="text-xs text-slate-500">{k.key_prefix}... • {k.revoked_at ? 'Revoked' : 'Active'}</div>
                  </div>
                  {!k.revoked_at && (
                    <button onClick={() => revokeKey.mutate(k.id)} className="text-xs text-rose-600">Revoke</button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
