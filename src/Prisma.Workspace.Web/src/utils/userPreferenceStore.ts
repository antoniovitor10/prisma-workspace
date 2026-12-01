import { useMemo, useSyncExternalStore } from 'react';
import { api } from '../services/api';

/**
 * Preferência de interface por pessoa e por organização.
 *
 * A API ainda não guarda preferência de interface por usuário, então isto vive no navegador:
 * vale só para o aparelho. É o único ponto que lê e grava; trocar por uma rota muda só aqui.
 *
 * `parse` recebe o JSON gravado (ou `null`) e devolve sempre um valor válido: conteúdo
 * inválido ou antigo volta ao padrão sem quebrar a tela.
 */
export function createUserPreferenceStore<T>(name: string, parse: (value: unknown) => T) {
  const changeEvent = `${name}-change`;
  const storageKey = () =>
    `prisma_workspace_${name}:${api.getOrganizationId() ?? 'sem-organizacao'}:${api.getUserId() ?? 'sem-usuario'}`;

  const readRaw = (): string | null => {
    try { return localStorage.getItem(storageKey()); } catch { return null; }
  };
  const parseRaw = (raw: string | null): T => {
    try { return parse(raw ? JSON.parse(raw) : null); } catch { return parse(null); }
  };
  const subscribe = (onChange: () => void) => {
    window.addEventListener(changeEvent, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener(changeEvent, onChange);
      window.removeEventListener('storage', onChange);
    };
  };
  const read = () => parseRaw(readRaw());

  return {
    read,
    update(change: (current: T) => T) {
      try {
        localStorage.setItem(storageKey(), JSON.stringify(change(read())));
        window.dispatchEvent(new Event(changeEvent));
      } catch { /* preferência é conveniência: sem armazenamento, a tela segue funcionando */ }
    },
    usePreference(): T {
      const raw = useSyncExternalStore(subscribe, readRaw);
      return useMemo(() => parseRaw(raw), [raw]);
    },
  };
}

/** Objeto gravado, ou vazio quando o conteúdo não é um objeto. */
export const asRecord = (value: unknown): Record<string, unknown> =>
  (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
