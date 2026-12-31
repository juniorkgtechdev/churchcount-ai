'use client';

import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Camera, Radio, Users, UserCheck, Music, Baby } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, getStoredUser, WS_URL } from '@/lib/api';

interface DashboardData {
  church: { id: string; name: string; estimatedMembers: number; biometricEnabled: boolean };
  activeSessions: Array<{
    id: string; title: string; status: string; totalCount: number;
    adultCount: number; childCount: number; staffCount: number; musicianCount: number;
  }>;
  recentSessions: Array<{
    id: string; title: string; status: string; serviceDate: string;
    totalCount: number; adultCount: number; childCount: number; staffCount: number; musicianCount: number;
  }>;
  cameraSummary: { total: number; online: number; offline: number };
  teamSummary: { activeStaff: number; activeMusicians: number; openMaintenance: number };
  participationsSummary: { total: number; adults: number; children: number; staff: number; musicians: number; note: string };
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiFetch<DashboardData>('/reports/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
    const user = getStoredUser();
    if (!user?.churchId) return;

    const socket = io(`${WS_URL}/counting`, { transports: ['websocket', 'polling'] });
    socket.on('connect', () => {
      setWsConnected(true);
      socket.emit('join-church', { churchId: user.churchId });
    });
    socket.on('disconnect', () => setWsConnected(false));
    socket.on('count:updated', () => {
      loadDashboard();
    });
    return () => {
      socket.disconnect();
    };
  }, [loadDashboard]);

  const active = data?.activeSessions?.[0];
  const chartData = (data?.recentSessions || [])
    .slice()
    .reverse()
    .map((s) => ({
      name: s.title.length > 20 ? `${s.title.slice(0, 20)}…` : s.title,
      Adultos: s.adultCount,
      Crianças: s.childCount,
      Staff: s.staffCount,
      Músicos: s.musicianCount,
    }));

  return (
    <AppShell>
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Painel de Frequência
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {data?.church?.name || 'Carregando igreja...'} · Deduplicação entre entradas e classificação dinâmica por culto
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700">
          <Radio className={`h-3.5 w-3.5 ${wsConnected ? 'text-emerald-600' : 'text-slate-400'}`} />
          {wsConnected ? 'Tempo real conectado' : 'Reconectando WebSocket'}
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard label={active ? 'Total (sessão ativa)' : 'Total participações'} value={active ? active.totalCount : data?.participationsSummary.total ?? 0} icon={Users} accent="emerald" />
        <KpiCard label="Adultos" value={active ? active.adultCount : data?.participationsSummary.adults ?? 0} icon={Users} accent="slate" />
        <KpiCard label="Crianças" value={active ? active.childCount : data?.participationsSummary.children ?? 0} icon={Baby} accent="slate" />
        <KpiCard label="Staff confirmado" value={active ? active.staffCount : data?.participationsSummary.staff ?? 0} icon={UserCheck} accent="slate" />
        <KpiCard label="Músicos confirmados" value={active ? active.musicianCount : data?.participationsSummary.musicians ?? 0} icon={Music} accent="slate" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Comparativo por sessão de culto</h2>
            <p className="text-xs text-slate-500">
              Participações contabilizadas por categoria (visitantes anônimos e equipe escalada/confirmada).
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Adultos" stackId="a" fill="#0f172a" radius={[0, 0, 0, 0]} />
                <Bar dataKey="Crianças" stackId="a" fill="#059669" />
                <Bar dataKey="Staff" stackId="a" fill="#0284c7" />
                <Bar dataKey="Músicos" stackId="a" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Câmeras</h2>
              <Camera className="h-4 w-4 text-slate-400" />
            </div>
            <div className="text-3xl font-semibold text-slate-900">
              {data?.cameraSummary.online ?? 0}/{data?.cameraSummary.total ?? 0}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Online no monitoramento RTSP isolado ({data?.cameraSummary.offline ?? 0} offline)
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-base font-semibold text-slate-900">Equipes e Infraestrutura</h2>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Staff ativo</dt>
                <dd className="font-medium text-slate-900">{data?.teamSummary.activeStaff ?? 0}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Músicos ativos</dt>
                <dd className="font-medium text-slate-900">{data?.teamSummary.activeMusicians ?? 0}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Manutenções abertas</dt>
                <dd className="font-medium text-slate-900">{data?.teamSummary.openMaintenance ?? 0}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Biometria de equipe</dt>
                <dd className="font-medium text-slate-900">{data?.church?.biometricEnabled ? 'Habilitada (LGPD)' : 'Desativada'}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <p className="mt-6 text-xs text-slate-500">{data?.participationsSummary.note}</p>
    </AppShell>
  );
}

function KpiCard({
  label,
  value,
  icon: Icon,
  accent,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  accent: 'emerald' | 'slate';
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <Icon className={`h-4 w-4 ${accent === 'emerald' ? 'text-emerald-600' : 'text-slate-400'}`} />
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{value}</div>
    </div>
  );
}
