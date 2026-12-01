import { asRecord, createUserPreferenceStore } from '../../utils/userPreferenceStore';

/** Quadro favorito, uso dos quadros e visão do Início, por pessoa e por organização. */
export interface BoardUsage { count: number; lastOpenedAt: string }
export interface BoardPreferences {
  favoriteBoardId: string | null;
  usage: Record<string, BoardUsage>;
  /** Quadro que a pessoa deixou em exibição no Início. Não mexe no favorito. */
  homeBoardId: string | null;
  /** Último quadro escolhido em "Outros quadros": continua entre as abas. */
  pickedBoardId: string | null;
}

const MAX_TRACKED_BOARDS = 50;
export const MAX_HOME_BOARD_TABS = 4;

const idOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);

const isUsage = (value: unknown): value is BoardUsage => {
  const { count, lastOpenedAt } = asRecord(value);
  return typeof count === 'number' && typeof lastOpenedAt === 'string';
};

const store = createUserPreferenceStore<BoardPreferences>('board_preferences', raw => {
  const value = asRecord(raw);
  return {
    favoriteBoardId: idOrNull(value.favoriteBoardId),
    usage: Object.fromEntries(Object.entries(asRecord(value.usage)).filter((entry): entry is [string, BoardUsage] => isUsage(entry[1]))),
    homeBoardId: idOrNull(value.homeBoardId),
    pickedBoardId: idOrNull(value.pickedBoardId),
  };
});

export const readBoardPreferences = store.read;
export const useBoardPreferences = store.usePreference;

/**
 * Um favorito por pessoa e organização: marcar outro quadro substitui o anterior e passa a ser
 * a visão do Início. Desmarcar mantém em exibição o quadro que já estava lá.
 */
export function setFavoriteBoard(boardId: string | null) {
  store.update(current => ({
    ...current,
    favoriteBoardId: boardId,
    homeBoardId: boardId ? null : current.homeBoardId ?? current.favoriteBoardId,
  }));
}

/** Troca o quadro em exibição no Início sem mexer no favorito. */
export function showHomeBoard(boardId: string, { picked = false } = {}) {
  store.update(current => ({
    ...current,
    homeBoardId: boardId,
    pickedBoardId: picked ? boardId : current.pickedBoardId,
  }));
}

export function recordBoardOpened(boardId: string, openedAt: Date = new Date()) {
  store.update(current => {
    const usage = {
      ...current.usage,
      [boardId]: { count: (current.usage[boardId]?.count ?? 0) + 1, lastOpenedAt: openedAt.toISOString() },
    };
    const kept = Object.entries(usage)
      .sort(([, left], [, right]) => right.lastOpenedAt.localeCompare(left.lastOpenedAt))
      .slice(0, MAX_TRACKED_BOARDS);
    return { ...current, usage: Object.fromEntries(kept) };
  });
}

/** Mais abertos primeiro; no empate, o aberto há menos tempo. */
const byUsage = <T extends { id: string }>(boards: T[], { usage }: BoardPreferences) => boards
  .filter(board => usage[board.id])
  .sort((left, right) => {
    const a = usage[left.id];
    const b = usage[right.id];
    return b.count - a.count || b.lastOpenedAt.localeCompare(a.lastOpenedAt);
  });

/** Visão escolhida; sem ela, o favorito; sem ele, o quadro mais aberto. Só entre os quadros acessíveis. */
export function resolveHomeBoard<T extends { id: string }>(boards: T[], preferences: BoardPreferences) {
  const find = (id: string | null) => boards.find(board => board.id === id) ?? null;
  const favorite = find(preferences.favoriteBoardId);
  const mostUsed = byUsage(boards, preferences)[0] ?? null;
  const board = find(preferences.homeBoardId) ?? favorite ?? mostUsed;
  return {
    board,
    isFavorite: board !== null && board.id === favorite?.id,
    isMostUsed: board !== null && board.id === mostUsed?.id,
    favoriteUnavailable: preferences.favoriteBoardId !== null && !favorite,
  };
}

/**
 * Abas do Início: favorito, mais usados e, se sobrar lugar, os demais, até o limite. O quadro em
 * exibição e o último escolhido em "Outros quadros" sempre entram; trocar de aba não muda a ordem.
 */
export function homeBoardTabs<T extends { id: string }>(boards: T[], preferences: BoardPreferences, shownId: string): T[] {
  const ranked = [...new Set([
    ...boards.filter(board => board.id === preferences.favoriteBoardId),
    ...byUsage(boards, preferences),
    ...boards,
  ])];
  const required = ranked.filter(board => board.id === shownId || board.id === preferences.pickedBoardId);
  const others = ranked.filter(board => !required.includes(board)).slice(0, MAX_HOME_BOARD_TABS - required.length);
  return ranked.filter(board => required.includes(board) || others.includes(board));
}
