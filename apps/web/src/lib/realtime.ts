'use client';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { io, Socket } from 'socket.io-client';
import { currentSpace } from './api';

/**
 * Client temps reel (Socket.IO). Principes :
 *  - un evenement n'est JAMAIS une preuve de succes : il declenche une relecture REST ou applique un etat envoye par le serveur ;
 *  - a chaque (re)connexion, chaque ecran se resynchronise par REST (aucun evenement manque n'est rejoue) ;
 *  - authentification par le cookie de session HttpOnly (meme origine, chemin /api/socket.io) ;
 *  - transports « polling » puis « websocket » : fonctionne derriere tout proxy, passe en WebSocket quand c'est possible.
 */
export type LiveState = 'connecting' | 'live' | 'offline';

let socket: Socket | null = null;
let state: LiveState = 'connecting';
const stateSubs = new Set<() => void>();
const syncSubs = new Set<() => void>();
const setState = (s: LiveState) => { if (state !== s) { state = s; stateSubs.forEach((f) => f()); } };

function ensure(): Socket {
  if (socket) return socket;
  const s = io({ path: '/api/socket.io', withCredentials: true, query: { space: currentSpace() }, reconnectionDelay: 800, reconnectionDelayMax: 8000, timeout: 8000 });
  s.on('connect', () => setState('connecting'));
  s.on('ready', () => { setState('live'); syncSubs.forEach((f) => f()); }); // resynchronisation REST apres (re)connexion
  s.on('disconnect', () => setState('offline'));
  s.on('connect_error', () => setState('offline'));
  socket = s;
  return s;
}

/** Ferme la connexion (deconnexion de l'utilisateur). */
export function closeRealtime() { socket?.close(); socket = null; setState('connecting'); }

export function useLiveState(): LiveState {
  return useSyncExternalStore(
    (cb) => { stateSubs.add(cb); ensure(); return () => { stateSubs.delete(cb); }; },
    () => state,
    () => 'connecting' as LiveState,
  );
}

/**
 * Abonne l'ecran a des evenements serveur. `onSync` est appele a chaque connexion/reconnexion (relecture REST).
 * Les gestionnaires sont toujours a jour (pas de re-abonnement a chaque rendu).
 */
export function useRealtime(handlers: Record<string, (data: any) => void>, onSync?: () => void) {
  const h = useRef(handlers); h.current = handlers;
  const sy = useRef(onSync); sy.current = onSync;
  const names = Object.keys(handlers).join('|');
  useEffect(() => {
    const s = ensure();
    const bound = names.split('|').filter(Boolean).map((n) => { const f = (d: unknown) => h.current[n]?.(d); s.on(n, f); return [n, f] as const; });
    const sync = () => sy.current?.();
    syncSubs.add(sync);
    return () => { bound.forEach(([n, f]) => s.off(n, f)); syncSubs.delete(sync); };
  }, [names]);
}
