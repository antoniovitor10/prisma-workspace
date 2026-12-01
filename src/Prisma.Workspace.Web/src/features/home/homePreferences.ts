import { asRecord, createUserPreferenceStore } from '../../utils/userPreferenceStore';

/** Blocos do Início, na ordem padrão. A saudação fica fora: aparece sempre. */
export const HOME_BLOCKS = [
  { id: 'time', name: 'Meu Tempo', description: 'Horas de hoje e da semana e cronômetro.' },
  { id: 'board', name: 'Seu quadro', description: 'Colunas e cards do quadro escolhido.' },
  { id: 'summary', name: 'Resumo', description: 'Atribuídas, para hoje, atrasadas e bloqueadas.' },
  { id: 'focus', name: 'Sua prioridade agora', description: 'As tarefas que pedem atenção primeiro.' },
  { id: 'projects', name: 'Projetos recentes', description: 'Os últimos projetos com movimento.' },
  { id: 'shortcuts', name: 'Acesso rápido', description: 'Atalhos para as telas mais usadas.' },
] as const;

export type HomeBlockId = typeof HOME_BLOCKS[number]['id'];
export interface HomePreferences {
  /** Todos os blocos, na ordem em que aparecem. */
  order: HomeBlockId[];
  hidden: HomeBlockId[];
  /** Dias da semana abertos em Meu Tempo. */
  timeDaysOpen: boolean;
}

const DEFAULT_ORDER: HomeBlockId[] = HOME_BLOCKS.map(block => block.id);

const knownBlocks = (value: unknown): HomeBlockId[] =>
  (Array.isArray(value) ? [...new Set(value)].filter((id): id is HomeBlockId => DEFAULT_ORDER.includes(id)) : []);

const store = createUserPreferenceStore<HomePreferences>('home_preferences', raw => {
  const value = asRecord(raw);
  const order = knownBlocks(value.order);
  return {
    // Bloco novo, ainda fora da ordem gravada, entra no fim.
    order: [...order, ...DEFAULT_ORDER.filter(id => !order.includes(id))],
    hidden: knownBlocks(value.hidden),
    timeDaysOpen: value.timeDaysOpen === true,
  };
});

export const readHomePreferences = store.read;
export const useHomePreferences = store.usePreference;

export function setHomeBlockVisible(id: HomeBlockId, visible: boolean) {
  store.update(current => ({
    ...current,
    hidden: visible ? current.hidden.filter(item => item !== id) : [...new Set([...current.hidden, id])],
  }));
}

export function moveHomeBlock(id: HomeBlockId, direction: -1 | 1) {
  store.update(current => {
    const from = current.order.indexOf(id);
    const to = from + direction;
    if (to < 0 || to >= current.order.length) return current;
    const order = [...current.order];
    [order[from], order[to]] = [order[to], order[from]];
    return { ...current, order };
  });
}

export function restoreHomeBlocks() {
  store.update(current => ({ ...current, order: DEFAULT_ORDER, hidden: [] }));
}

export function setTimeDaysOpen(open: boolean) {
  store.update(current => ({ ...current, timeDaysOpen: open }));
}

export type HomeRow = { kind: 'wide'; id: HomeBlockId } | { kind: 'columns'; columns: HomeBlockId[][] };

const LIST_BLOCKS: HomeBlockId[] = ['focus', 'projects', 'shortcuts'];

/**
 * Blocos visíveis em linhas, na ordem escolhida. Bloco largo ocupa a linha inteira. Blocos de
 * lista seguidos dividem a linha: com "Sua prioridade agora" no grupo, ela é a coluna larga e os
 * vizinhos seguidos se empilham numa coluna estreita; sem ela, cada um tem a própria coluna.
 */
export function homeRows({ order, hidden }: HomePreferences): HomeRow[] {
  const groups: HomeBlockId[][] = [];
  order.filter(id => !hidden.includes(id)).forEach(id => {
    const group = groups.at(-1);
    if (group && LIST_BLOCKS.includes(id) && LIST_BLOCKS.includes(group[0])) group.push(id);
    else groups.push([id]);
  });
  return groups.map(group => {
    if (!LIST_BLOCKS.includes(group[0])) return { kind: 'wide', id: group[0] };
    const columns: HomeBlockId[][] = [];
    group.forEach(id => {
      const column = columns.at(-1);
      if (group.includes('focus') && column && id !== 'focus' && column[0] !== 'focus') column.push(id);
      else columns.push([id]);
    });
    return { kind: 'columns', columns };
  });
}
