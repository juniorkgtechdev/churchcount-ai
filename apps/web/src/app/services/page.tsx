'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

const STATUS_BADGE: Record<string, string> = {
  SCHEDULED: 'bg-slate-100 text-slate-700',
  AWAITING_OPEN: 'bg-amber-50 text-amber-700',
  IN_PROGRESS: 'bg-emerald-50 text-emerald-700',
  CLOSED: 'bg-slate-200 text-slate-700',
  CANCELLED: 'bg-red-50 text-red-700',
};

export default function ServicesPage() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const res = await apiFetch<any[]>('/services/sessions');
    setSessions(res);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function transition(id: string, action: 'OPEN' | 'CLOSE' | 'CANCEL') {
    setMessage('');
    try {
      await apiFetch(`/services/sessions/${id}/transition`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setMessage(`Sessão atualizada (${action}).`);
      load();
    } catch (err: any) {
      setMessage(err.message);
    }
  }

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Cultos e Sessões</h1>
        <p className="mt-1 text-sm text-slate-500">
          Cada culto possui sessão de contagem independente com abertura e encerramento automáticos ou manuais auditados.
        </p>
      </div>

      {message && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">{message}</div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Sessão</th>
              <th className="px-4 py-3">Data</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-right">Adultos</th>
              <th className="px-4 py-3 text-right">Crianças</th>
              <th className="px-4 py-3 text-right">Staff</th>
              <th className="px-4 py-3 text-right">Músicos</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-medium text-slate-900">{s.title}</td>
                <td className="px-4 py-3 text-slate-600">{String(s.serviceDate).slice(0, 10)}</td>
                <td className="px-4 py-3">
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE[s.status] || 'bg-slate-100'}`}>
                    {s.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums">{s.totalCount}</td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-600">{s.adultCount}</td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-600">{s.childCount}</td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-600">{s.staffCount}</td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-600">{s.musicianCount}</td>
                <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                  {s.status !== 'IN_PROGRESS' && s.status !== 'CANCELLED' && (
                    <button onClick={() => transition(s.id, 'OPEN')} className="text-xs font-medium text-emerald-700 hover:underline">Abrir</button>
                  )}
                  {s.status === 'IN_PROGRESS' && (
                    <button onClick={() => transition(s.id, 'CLOSE')} className="text-xs font-medium text-slate-700 hover:underline">Encerrar</button>
                  )}
                  {s.status !== 'CLOSED' && s.status !== 'CANCELLED' && (
                    <button onClick={() => transition(s.id, 'CANCEL')} className="text-xs font-medium text-red-600 hover:underline">Cancelar</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
