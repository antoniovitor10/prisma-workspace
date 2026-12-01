import { useMemo, useSyncExternalStore } from 'react';
import { api } from '../../services/api';

/**
 * Quadro favorito e uso dos quadros, por pessoa e por organização.
 *
 * A API ainda não guarda preferência de interface por usuário, então isto vive no navegador:
 * vale só para o aparelho em que a pessoa marcou. Trocar por uma rota muda apenas este arquivo.
 */
export interface BoardUsage { count: number; lastOpenedAt: string }
export interface BoardPreferences { favoriteBoardId: string | null; usage: Record<string, BoardUsage> }

const CHANGE_EVENT = 'board-preferences-change';
const MAX_TRACKED_BOARDS = 50;
const EMPTY: BoardPreferences = { favoriteBoardId: null, usage: {} };

const storageKey = () =>
  `prisma_workspace_board_preferences:${api.getOrganizationId() ?? 'sem-organizacao'}:${api.getUserId() ?? 'sem-usuario'}`;

function readRaw(): string | null {
  try { return localStorage.getItem(storageKey()); } catch { return null; }
}

function parse(raw: string | null): BoardPreferences {
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as Partial<BoardPreferences> | null;
    const usage = Object.entries(value?.usage ?? {})
      .filter(([, entry]) => typeof entry?.count === 'number' && typeof entry?.lastOpenedAt === 'string');
    return {
      favoriteBoardId: typeof value?.favoriteBoardId === 'string' ? value.favoriteBoardId : null,
      usage: Object.fromEntries(usage),
    };
  } catch { return EMPTY; }
}

function write(next: BoardPreferences) {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(next));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch { /* preferência é conveniência: sem armazenamento, a tela segue funcionando */ }
}

export const readBoardPreferences = () => parse(readRaw());

/** Um favorito por pessoa e organização: marcar outro quadro substitui o anterior. */
export function setFavoriteBoard(boardId: string | null) {
  write({ ...readBoardPreferences(), favoriteBoardId: boardId });
}

export function recordBoardOpened(boardId: string, openedAt: Date = new Date()) {
  const current = readBoardPreferences();
  const usage = {
    ...current.usage,
    [boardId]: { count: (current.usage[boardId]?.count ?? 0) + 1, lastOpenedAt: openedAt.toISOString() },
  };
  const kept = Object.entries(usage)
    .sort(([, left], [, right]) => right.lastOpenedAt.localeCompare(left.lastOpenedAt))
    .slice(0, MAX_TRACKED_BOARDS);
  write({ ...current, usage: Object.fromEntries(kept) });
}

/** Favorito; sem ele, o quadro mais aberto (empate: o mais recente). Só entre os quadros acessíveis. */
export function resolveHomeBoard<T extends { id: string }>(boards: T[], preferences: BoardPreferences) {
  const favorite = boards.find(board => board.id === preferences.favoriteBoardId);
  if (favorite) return { board: favorite, isFavorite: true, favoriteUnavailable: false };
  const mostUsed = boards
    .filter(board => preferences.usage[board.id])
    .sort((left, right) => {
      const a = preferences.usage[left.id];
      const b = preferences.usage[right.id];
      return b.count - a.count || b.lastOpenedAt.localeCompare(a.lastOpenedAt);
    })[0] ?? null;
  return { board: mostUsed, isFavorite: false, favoriteUnavailable: preferences.favoriteBoardId !== null };
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useBoardPreferences(): BoardPreferences {
  const raw = useSyncExternalStore(subscribe, readRaw);
  return useMemo(() => parse(raw), [raw]);
}
