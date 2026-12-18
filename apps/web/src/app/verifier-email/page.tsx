'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { PublicShell } from '@/components/PublicShell';
import { Loading, Notice, Skeleton } from '@/components/ui';
import { ApiError, api } from '@/lib/api';

function Inner() {
  const q = useSearchParams();
  const [r, setR] = useState<{ ok: boolean; msg: string } | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return; once.current = true;
    const token = q.get('token');
    if (!token) { setR({ ok: false, msg: 'Lien incomplet.' }); return; }
    api('/v1/auth/email/verify', { method: 'POST', body: { token } }).then(() => setR({ ok: true, msg: 'Votre adresse e-mail est confirmée.' })).catch((e) => setR({ ok: false, msg: e instanceof ApiError ? e.message : 'Erreur' }));
  }, [q]);
  return (
    <PublicShell>
      <h1 className="text-3xl font-extrabold text-brand">Vérification de l’adresse e-mail</h1>
      {!r ? <Loading><Skeleton className="mt-5 h-20" /></Loading> : <Notice tone={r.ok ? 'ok' : 'danger'} className="mt-5">{r.msg}</Notice>}
      {r?.ok && <div className="mt-5 flex flex-wrap gap-3"><Link className="btn btn-primary" href="/pro/demarrage">Continuer dans l’espace pro</Link><Link className="btn btn-ghost" href="/mes-cartes">Mes cartes</Link></div>}
    </PublicShell>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
