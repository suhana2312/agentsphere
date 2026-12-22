'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Prompt {
  id: string;
  name: string;
  description: string;
  version_count: number;
  latest_published_version: number | null;
}

interface PromptVersion {
  id: string;
  version_number: number;
  status: string;
  template_text: string;
  change_description: string;
  author_name: string;
  created_at: string;
}

export default function PromptsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [templateText, setTemplateText] = useState('Answer {{query}} using {{context}}.');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newDraftText, setNewDraftText] = useState('');
  const [changeDesc, setChangeDesc] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: prompts } = useQuery({
    queryKey: ['prompts'],
    queryFn: () => apiFetch<Prompt[]>('/prompts'),
  });

  const { data: versions } = useQuery({
    queryKey: ['prompt-versions', selectedId],
    queryFn: () => apiFetch<PromptVersion[]>(`/prompts/${selectedId}/versions`),
    enabled: Boolean(selectedId),
  });

  const createPrompt = useMutation({
    mutationFn: () =>
      apiFetch('/prompts', {
        method: 'POST',
        body: JSON.stringify({ name, templateText, variables: ['query', 'context'] }),
      }),
    onSuccess: () => {
      setName('');
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['prompts'] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const createVersion = useMutation({
    mutationFn: () =>
      apiFetch(`/prompts/${selectedId}/versions`, {
        method: 'POST',
        body: JSON.stringify({ templateText: newDraftText, changeDescription: changeDesc || 'Updated draft' }),
      }),
    onSuccess: () => {
      setNewDraftText('');
      setChangeDesc('');
      qc.invalidateQueries({ queryKey: ['prompt-versions', selectedId] });
      qc.invalidateQueries({ queryKey: ['prompts'] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const publishVersion = useMutation({
    mutationFn: (versionId: string) =>
      apiFetch(`/prompts/${selectedId}/versions/${versionId}/publish`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['prompt-versions', selectedId] });
      qc.invalidateQueries({ queryKey: ['prompts'] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const rollbackVersion = useMutation({
    mutationFn: (versionId: string) =>
      apiFetch(`/prompts/${selectedId}/versions/${versionId}/rollback`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['prompt-versions', selectedId] });
      qc.invalidateQueries({ queryKey: ['prompts'] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Prompt Editor &amp; Version Governance</h1>
        {errorMsg && (
          <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-lg text-sm">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createPrompt.mutate();
            }}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <h2 className="font-semibold text-slate-800">Create Prompt</h2>
            <input
              required
              placeholder="Prompt name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={4}
              value={templateText}
              onChange={(e) => setTemplateText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <button
              type="submit"
              className="w-full py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium"
            >
              Create Draft
            </button>
          </form>

          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <h2 className="font-semibold text-slate-800">Prompts</h2>
              {prompts?.map((p) => (
                <div key={p.id} className="flex items-center justify-between border rounded p-3">
                  <div>
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      Versions: {p.version_count} • Published: {p.latest_published_version ? `v${p.latest_published_version}` : 'None'}
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedId(p.id)}
                    className="px-3 py-1.5 text-xs bg-indigo-50 text-indigo-700 rounded"
                  >
                    Manage Versions
                  </button>
                </div>
              ))}
            </div>

            {selectedId && (
              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-semibold text-slate-800">Version History</h2>
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    placeholder="New draft template..."
                    value={newDraftText}
                    onChange={(e) => setNewDraftText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                  <div className="flex gap-2">
                    <input
                      placeholder="Change description"
                      value={changeDesc}
                      onChange={(e) => setChangeDesc(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => createVersion.mutate()}
                      className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm"
                    >
                      Save Draft
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {versions?.map((v) => (
                    <div key={v.id} className="border rounded p-3 text-sm space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          v{v.version_number} — <span className="text-indigo-600">{v.status}</span>
                        </span>
                        <div className="flex gap-2">
                          {v.status === 'DRAFT' && (
                            <button
                              onClick={() => publishVersion.mutate(v.id)}
                              className="px-2.5 py-1 text-xs bg-emerald-600 text-white rounded"
                            >
                              Publish
                            </button>
                          )}
                          <button
                            onClick={() => rollbackVersion.mutate(v.id)}
                            className="px-2.5 py-1 text-xs bg-slate-100 text-slate-700 rounded"
                          >
                            Restore as New Published
                          </button>
                        </div>
                      </div>
                      <div className="text-xs text-slate-500">{v.change_description} • by {v.author_name}</div>
                      <pre className="bg-slate-50 p-2 rounded text-xs font-mono whitespace-pre-wrap">{v.template_text}</pre>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
