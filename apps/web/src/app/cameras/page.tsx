'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

export default function CamerasPage() {
  const [cameras, setCameras] = useState<any[]>([]);
  const [resultMsg, setResultMsg] = useState('');

  const load = useCallback(async () => {
    const res = await apiFetch<any[]>('/cameras');
    setCameras(res);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function testCamera(id: string, name: string) {
    setResultMsg(`Testando conectividade TCP de ${name}...`);
    try {
      const res = await apiFetch(`/cameras/${id}/test-connection`, { method: 'POST' });
      setResultMsg(`${name}: ${res.reachable ? 'ONLINE' : 'OFFLINE'} (${res.latencyMs}ms)`);
      load();
    } catch (err: any) {
      setResultMsg(err.message);
    }
  }

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Entradas e Câmeras</h1>
        <p className="mt-1 text-sm text-slate-500">
          Credenciais RTSP armazenadas criptografadas (AES-256-GCM) e nunca expostas ao navegador ou aplicativo mobile.
        </p>
      </div>

      {resultMsg && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">{resultMsg}</div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {cameras.map((cam) => (
          <div key={cam.id} className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{cam.name}</h2>
                <p className="text-xs text-slate-500">{cam.entrance?.name}</p>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${cam.status === 'ONLINE' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                {cam.status}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div><dt className="text-slate-500">Host / Porta</dt><dd className="font-medium text-slate-900">{cam.host}:{cam.port}</dd></div>
              <div><dt className="text-slate-500">Protocolo</dt><dd className="font-medium text-slate-900">{cam.protocol}</dd></div>
              <div><dt className="text-slate-500">Resolução / FPS</dt><dd className="font-medium text-slate-900">{cam.resolution || '-'} · {cam.fps || '-'} fps</dd></div>
              <div><dt className="text-slate-500">Stream RTSP</dt><dd className="font-medium text-emerald-700">{cam.rtspConfigured ? 'Criptografado (AES-256)' : 'Não configurado'}</dd></div>
            </dl>

            <button
              onClick={() => testCamera(cam.id, cam.name)}
              className="mt-5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Testar conexão TCP
            </button>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
