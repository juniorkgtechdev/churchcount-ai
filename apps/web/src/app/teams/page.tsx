'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

export default function TeamsPage() {
  const [tab, setTab] = useState<'staff' | 'musicians'>('staff');
  const [staff, setStaff] = useState<any[]>([]);
  const [musicians, setMusicians] = useState<any[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiFetch<any[]>('/staff').catch(() => []),
      apiFetch<any[]>('/musicians').catch(() => []),
    ])
      .then(([s, m]) => {
        setStaff(s);
        setMusicians(m);
      })
      .catch((err) => setError(err.message));
  }, []);

  return (
    <AppShell>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Staff e Músicos</h1>
          <p className="mt-1 text-sm text-slate-500">
            Módulos independentes. A classificação como Staff ou Músico depende da escala e confirmação na sessão atual.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            onClick={() => setTab('staff')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${tab === 'staff' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Staff ({staff.length})
          </button>
          <button
            onClick={() => setTab('musicians')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${tab === 'musicians' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Músicos ({musicians.length})
          </button>
        </div>
      </div>

      {error && <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {tab === 'staff' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Nome</th>
                <th className="px-4 py-3">Setor</th>
                <th className="px-4 py-3">Função</th>
                <th className="px-4 py-3">Equipe</th>
                <th className="px-4 py-3">Biometria LGPD</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{m.fullName}</td>
                  <td className="px-4 py-3 text-slate-600">{m.department}</td>
                  <td className="px-4 py-3 text-slate-600">{m.roleTitle}</td>
                  <td className="px-4 py-3 text-slate-600">{m.teamName || '-'}</td>
                  <td className="px-4 py-3 text-xs">{m.biometricAuthorized ? 'Autorizada' : 'Não habilitada'}</td>
                  <td className="px-4 py-3 text-xs font-medium text-emerald-700">{m.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Nome</th>
                <th className="px-4 py-3">Instrumentos</th>
                <th className="px-4 py-3">Equipe</th>
                <th className="px-4 py-3">Especialidades</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {musicians.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{m.fullName}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {(m.instruments || []).map((i: any) => i.instrument?.name).join(', ') || '-'}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{m.worshipTeam || '-'}</td>
                  <td className="px-4 py-3 text-slate-600">{(m.specialties || []).join(', ') || '-'}</td>
                  <td className="px-4 py-3 text-xs font-medium text-emerald-700">{m.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}
