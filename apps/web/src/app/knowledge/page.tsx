'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface KnowledgeSource {
  id: string;
  name: string;
  document_count: number;
}

interface DocItem {
  id: string;
  filename: string;
  status: string;
  chunk_count: number;
  source_name: string;
}

export default function KnowledgePage() {
  const qc = useQueryClient();
  const [sourceName, setSourceName] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ filename: string; content: string; score: number }>>([]);
  const [err, setErr] = useState<string | null>(null);

  const { data: sources } = useQuery({
    queryKey: ['knowledge-sources'],
    queryFn: () => apiFetch<KnowledgeSource[]>('/knowledge/sources'),
  });

  const { data: docs } = useQuery({
    queryKey: ['knowledge-documents'],
    queryFn: () => apiFetch<DocItem[]>('/knowledge/documents'),
  });

  const createSource = useMutation({
    mutationFn: () =>
      apiFetch('/knowledge/sources', {
        method: 'POST',
        body: JSON.stringify({ name: sourceName }),
      }),
    onSuccess: () => {
      setSourceName('');
      qc.invalidateQueries({ queryKey: ['knowledge-sources'] });
    },
  });

  const uploadDoc = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('knowledgeSourceId', selectedSourceId || sources?.[0]?.id || '');
      if (file) fd.append('file', file);
      return apiFetch('/knowledge/documents', { method: 'POST', body: fd });
    },
    onSuccess: () => {
      setFile(null);
      setErr(null);
      qc.invalidateQueries({ queryKey: ['knowledge-documents'] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const retrieve = useMutation({
    mutationFn: () =>
      apiFetch<{ results: Array<{ filename: string; content: string; score: number }> }>('/knowledge/retrieve', {
        method: 'POST',
        body: JSON.stringify({ query: searchQuery, topK: 5 }),
      }),
    onSuccess: (d) => setSearchResults(d.results),
    onError: (e: Error) => setErr(e.message),
  });

  const deleteDoc = useMutation({
    mutationFn: (id: string) => apiFetch(`/knowledge/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge-documents'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Knowledge Management</h1>
        {err && <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-lg text-sm">{err}</div>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createSource.mutate();
            }}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
          >
            <h2 className="font-semibold">Create Knowledge Source</h2>
            <input
              required
              placeholder="Source name"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm">
              Create Source
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              uploadDoc.mutate();
            }}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
          >
            <h2 className="font-semibold">Upload Document (.pdf, .txt, .md, .docx)</h2>
            <select
              value={selectedSourceId || sources?.[0]?.id || ''}
              onChange={(e) => setSelectedSourceId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {sources?.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <input
              type="file"
              accept=".pdf,.txt,.md,.docx"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-sm"
            />
            <button type="submit" disabled={!file} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm disabled:opacity-50">
              Upload &amp; Index
            </button>
          </form>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-semibold">Documents</h2>
          {!docs?.length ? (
            <div className="text-sm text-slate-500">No documents uploaded yet.</div>
          ) : (
            docs.map((d) => (
              <div key={d.id} className="flex items-center justify-between border rounded p-3 text-sm">
                <div>
                  <div className="font-medium">{d.filename}</div>
                  <div className="text-xs text-slate-500">
                    Source: {d.source_name} • Status: {d.status} • Chunks: {d.chunk_count}
                  </div>
                </div>
                <button
                  onClick={() => deleteDoc.mutate(d.id)}
                  className="px-3 py-1 text-xs bg-rose-50 text-rose-700 rounded"
                >
                  Delete
                </button>
              </div>
            ))
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-semibold">Retrieval Testing (Tenant-Isolated)</h2>
          <div className="flex gap-2">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Enter semantic search query..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              onClick={() => retrieve.mutate()}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm"
            >
              Search
            </button>
          </div>
          {searchResults.map((r, idx) => (
            <div key={idx} className="border rounded p-3 text-xs space-y-1 bg-slate-50">
              <div className="font-semibold">{r.filename} (Score: {r.score})</div>
              <div>{r.content}</div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
