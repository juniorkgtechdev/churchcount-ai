'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { API_URL, apiFetch, getToken } from '@/lib/api';

export default function ReportsPage() {
  const [report, setReport] = useState<any>(null);

  useEffect(() => {
    apiFetch('/reports/attendance').then(setReport).catch(() => {});
  }, []);

  async function downloadCsv() {
    const token = getToken();
    const res = await fetch(`${API_URL}/reports/attendance/export/csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'churchcount-frequencia.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Relatórios de Frequência</h1>
          <p className="mt-1 text-sm text-slate-500">
            Participações contabilizadas por culto, diferenciando claramente soma de cultos de pessoas distintas.
          </p>
        </div>
        <button
          onClick={downloadCsv}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Download className="h-4 w-4" />
          Exportar CSV
        </button>
      </div>

      {report && (
        <>
          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-600 space-y-1">
            <div><strong className="text-slate-900">Participações:</strong> {report.metricSemantics.participations}</div>
            <div><strong className="text-slate-900">Visitantes únicos:</strong> {report.metricSemantics.distinctVisitors}</div>
            <div><strong className="text-slate-900">Equipe identificada:</strong> {report.metricSemantics.distinctIdentifiedTeam}</div>
          </div>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4 mb-6">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs text-slate-500">Sessões</div>
              <div className="mt-1 text-2xl font-semibold">{report.totals.sessions}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs text-slate-500">Total participações</div>
              <div className="mt-1 text-2xl font-semibold">{report.totals.totalParticipations}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs text-slate-500">Staff distinto identificado</div>
              <div className="mt-1 text-2xl font-semibold">{report.totals.distinctIdentifiedStaff}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs text-slate-500">Músicos distintos identificados</div>
              <div className="mt-1 text-2xl font-semibold">{report.totals.distinctIdentifiedMusicians}</div>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}
