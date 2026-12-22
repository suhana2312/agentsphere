'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Provider {
  id: string;
  name: string;
  provider_type: string;
  default_model: string;
  masked_key: string;
  health_status: string;
}

export default function ProvidersPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [providerType, setProviderType] = useState<'MOCK' | 'OPENAI_COMPATIBLE'>('MOCK');
  const [defaultModel, setDefaultModel] = useState('mock-gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');

  const { data: providers } = useQuery({
    queryKey: ['providers'],
    queryFn: () => apiFetch<Provider[]>('/providers'),
  });

  const createProvider = useMutation({
    mutationFn: () =>
      apiFetch('/providers', {
        method: 'POST',
        body: JSON.stringify({
          name,
          providerType,
          defaultModel,
          apiKey: apiKey || undefined,
        }),
      }),
    onSuccess: () => {
      setName('');
      setApiKey('');
      qc.invalidateQueries({ queryKey: ['providers'] });
    },
  });

  const testHealth = useMutation({
    mutationFn: (id: string) => apiFetch(`/providers/${id}/test`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['providers'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Model Provider Settings</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createProvider.mutate();
          }}
          className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
        >
          <input required placeholder="Provider name" value={name} onChange={(e) => setName(e.target.value)} className="border rounded px-3 py-2 text-sm" />
          <select value={providerType} onChange={(e) => setProviderType(e.target.value as 'MOCK' | 'OPENAI_COMPATIBLE')} className="border rounded px-3 py-2 text-sm">
            <option value="MOCK">MOCK</option>
            <option value="OPENAI_COMPATIBLE">OPENAI_COMPATIBLE</option>
          </select>
          <input required placeholder="Model" value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} className="border rounded px-3 py-2 text-sm" />
          <button type="submit" className="bg-indigo-600 text-white rounded px-4 py-2 text-sm font-medium">
            Add Provider
          </button>
        </form>

        <div className="space-y-3">
          {providers?.map((p) => (
            <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between text-sm">
              <div>
                <div className="font-semibold">{p.name} ({p.provider_type})</div>
                <div className="text-xs text-slate-500">Model: {p.default_model} • Key: {p.masked_key || 'None'} • Status: {p.health_status}</div>
              </div>
              <button onClick={() => testHealth.mutate(p.id)} className="px-3 py-1.5 text-xs bg-indigo-50 text-indigo-700 rounded">
                Test Connection
              </button>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
