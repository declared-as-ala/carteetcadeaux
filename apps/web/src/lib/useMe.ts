'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError, Me, refreshMe } from './api';

/** Charge l'identite ; redirige vers la connexion si la session est absente ou expiree. */
export function useMe(kind: Me['kind'], loginPath: string) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    refreshMe().then((m) => {
      if (!live) return;
      if (m.kind !== kind) { router.replace(loginPath); return; }
      setMe(m);
    }).catch((e: unknown) => {
      if (!live) return;
      if (e instanceof ApiError && e.status === 401) router.replace(loginPath);
      else setError(e instanceof ApiError ? e.message : 'Erreur');
    });
    return () => { live = false; };
  }, [kind, loginPath, router]);
  return { me, error };
}
