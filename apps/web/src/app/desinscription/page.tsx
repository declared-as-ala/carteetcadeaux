'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PublicShell } from '@/components/PublicShell';
import { Notice, Spinner } from '@/components/ui';
import { ApiError, api } from '@/lib/api';

/** Desinscription en un clic (confirmation explicite pour eviter les desinscriptions par les antivirus qui suivent les liens). */
function Inner() {
  const q = useSearchParams();
  const [state, setState] = useState<{ t: 'idle' | 'busy' | 'done' | 'err'; msg?: string }>({ t: 'idle' });
  async function go() {
    setState({ t: 'busy' });
    try { const r = await api<{ merchant: string }>('/v1/public/unsubscribe', { method: 'POST', body: { c: q.get('c'), t: q.get('t') } }); setState({ t: 'done', msg: r.merchant }); }
    catch (e) { setState({ t: 'err', msg: e instanceof ApiError ? e.message : 'Erreur' }); }
  }
  return (
    <PublicShell>
      <h1 className="text-3xl font-extrabold text-brand">Se désinscrire</h1>
      {state.t === 'done' ? <Notice tone="ok" className="mt-5">Vous ne recevrez plus les offres de {state.msg}. Votre carte et vos tampons sont conservés.</Notice> : (
        <div className="panel mt-5">
          <p className="text-ink">Vous ne recevrez plus de messages commerciaux de ce commerce. Les messages de service (cadeau disponible) restent visibles dans votre carte.</p>
          {state.t === 'err' && <Notice tone="danger" className="mt-3">{state.msg}</Notice>}
          <button className="btn btn-primary mt-4" disabled={state.t === 'busy' || !q.get('c')} onClick={go}>{state.t === 'busy' ? <Spinner /> : null}Confirmer la désinscription</button>
        </div>
      )}
    </PublicShell>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
