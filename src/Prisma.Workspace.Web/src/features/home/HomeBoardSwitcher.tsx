import * as Dialog from '@radix-ui/react-dialog';
import { Search, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import styled from 'styled-components';
import { HomeDialogActions, HomeDialogContent, HomeDialogOverlay } from './HomeDialog.styles';

export interface SwitcherBoard { id: string; name: string; projectId?: string | null; projectName?: string }

const Bar = styled.div`
  display:flex;min-width:0;align-items:stretch;gap:8px;padding:8px 16px;border-bottom:1px solid ${({ theme }) => theme.color.border};background:${({ theme }) => theme.color.surfaceSubtle};
  @media(max-width:520px){flex-direction:column;}
`;
const Tabs = styled.div`position:relative;display:flex;min-width:0;gap:6px;overflow-x:auto;scroll-padding:0 12px;`;
const Tab = styled.button`
  display:grid;min-height:44px;max-width:220px;flex:0 0 auto;align-content:center;gap:1px;padding:4px 12px;text-align:left;border:1px solid transparent;border-radius:${({ theme }) => theme.radius.md};
  color:${({ theme }) => theme.color.textMutedAccessible};
  strong,small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  /* relative: prende o texto só de leitor de tela no corte do nome longo. */
  strong{position:relative;font-size:13px;}
  small{font-size:${({ theme }) => theme.fontSize.xs};}
  svg{margin-right:5px;vertical-align:-1px;fill:currentColor;}
  &:hover{border-color:${({ theme }) => theme.color.border};background:${({ theme }) => theme.color.surface};}
  &:focus-visible{outline-offset:-2px;}
  &[aria-selected='true']{border-color:${({ theme }) => theme.color.brandAccessible};background:${({ theme }) => theme.color.surface};}
  &[aria-selected='true'] strong{color:${({ theme }) => theme.color.brandAccessible};}
`;
const Others = styled.button`
  display:inline-flex;min-height:44px;flex:0 0 auto;align-items:center;justify-content:center;gap:6px;margin-left:auto;padding:0 12px;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};
  background:${({ theme }) => theme.color.surface};color:${({ theme }) => theme.color.text};font-size:${({ theme }) => theme.fontSize.xs};font-weight:700;white-space:nowrap;
  &:hover{border-color:${({ theme }) => theme.color.brand};}
  @media(max-width:520px){margin-left:0;}
`;
const SearchField = styled.label`
  display:flex;min-height:44px;flex:0 0 auto;align-items:center;gap:8px;padding:0 12px;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};color:${({ theme }) => theme.color.textMutedAccessible};
  input{min-width:0;flex:1;align-self:stretch;border:0;outline:0;background:transparent;color:${({ theme }) => theme.color.text};font-size:${({ theme }) => theme.fontSize.md};}
  &:focus-within{border-color:${({ theme }) => theme.color.brandAccessible};outline:2px solid ${({ theme }) => theme.color.accentBlue};outline-offset:1px;}
`;
const Groups = styled.div`
  display:grid;min-height:0;align-content:start;gap:14px;overflow-y:auto;
  h3{margin-bottom:4px;color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};overflow-wrap:anywhere;}
  ul{display:grid;gap:4px;list-style:none;}
  p{color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.sm};}
  button{display:flex;width:100%;min-height:44px;align-items:center;gap:8px;padding:6px 12px;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};color:${({ theme }) => theme.color.text};font-size:${({ theme }) => theme.fontSize.sm};text-align:left;overflow-wrap:anywhere;}
  button:hover{border-color:${({ theme }) => theme.color.brand};}
  button:focus-visible{outline-offset:-2px;}
  button[aria-current]{border-color:${({ theme }) => theme.color.brandAccessible};color:${({ theme }) => theme.color.brandAccessible};font-weight:700;}
  button svg{flex:0 0 auto;fill:currentColor;}
  button small{margin-left:auto;flex:0 0 auto;font-size:${({ theme }) => theme.fontSize.xs};}
`;

const normalize = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

interface Props {
  /** Id do painel que as abas controlam; a aba de cada quadro é `<panelId>-<id do quadro>`. */
  panelId: string;
  boards: SwitcherBoard[];
  tabs: SwitcherBoard[];
  shownId: string;
  favoriteId: string | null;
  onShow: (boardId: string) => void;
  onPick: (boardId: string) => void;
}

/** Troca do quadro em exibição no Início: abas e, com mais quadros, uma lista com busca. */
export function HomeBoardSwitcher({ panelId, boards, tabs, shownId, favoriteId, onShow, onPick }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const [othersOpen, setOthersOpen] = useState(false);

  // No celular só a faixa rola: a aba em exibição fica à vista sem mexer na página.
  useEffect(() => {
    const strip = list.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !tab) return;
    const start = tab.offsetLeft;
    if (start < strip.scrollLeft) strip.scrollLeft = start;
    else if (start + tab.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = start + tab.offsetWidth - strip.clientWidth;
  }, [shownId, tabs.length]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    // As setas só levam o foco; Enter ou espaço troca o quadro, sem carregar os do caminho.
    items[(target + items.length) % items.length]?.focus();
  };

  return (
    <Bar>
      <Tabs ref={list} role="tablist" aria-label="Trocar quadro" onKeyDown={handleKeyDown}>
        {tabs.map(board => (
          <Tab
            key={board.id}
            id={`${panelId}-${board.id}`}
            type="button"
            role="tab"
            aria-selected={board.id === shownId}
            aria-controls={board.id === shownId ? panelId : undefined}
            tabIndex={board.id === shownId ? 0 : -1}
            title={[board.projectName, board.name].filter(Boolean).join(' / ')}
            onClick={() => { if (board.id !== shownId) onShow(board.id); }}
          >
            <strong>
              {board.id === favoriteId && <Star size={12} aria-hidden="true" />}
              {board.name}
              {board.id === favoriteId && <span className="sr-only"> (favorito)</span>}
            </strong>
            {board.projectName && <small>{board.projectName}</small>}
          </Tab>
        ))}
      </Tabs>
      {boards.length > tabs.length && (
        <Dialog.Root open={othersOpen} onOpenChange={setOthersOpen}>
          <Dialog.Trigger asChild><Others type="button"><Search size={14} aria-hidden="true" />Outros quadros</Others></Dialog.Trigger>
          <Dialog.Portal>
            <HomeDialogOverlay />
            <HomeDialogContent aria-describedby={undefined}>
              <Dialog.Title>Outros quadros</Dialog.Title>
              <BoardSearch boards={boards} shownId={shownId} favoriteId={favoriteId} onPick={id => { setOthersOpen(false); onPick(id); }} />
              <HomeDialogActions><Dialog.Close>Fechar</Dialog.Close></HomeDialogActions>
            </HomeDialogContent>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </Bar>
  );
}

function BoardSearch({ boards, shownId, favoriteId, onPick }: Pick<Props, 'boards' | 'shownId' | 'favoriteId' | 'onPick'>) {
  const [search, setSearch] = useState('');
  const groups = useMemo(() => {
    const term = normalize(search.trim());
    // Pelo id: projetos diferentes podem ter o mesmo nome.
    const byProject = new Map<string, { project: string; items: SwitcherBoard[] }>();
    boards
      .filter(board => normalize(`${board.projectName ?? ''} ${board.name}`).includes(term))
      .forEach(board => {
        const key = board.projectId ?? '';
        const group = byProject.get(key) ?? { project: board.projectName ?? 'Sem projeto', items: [] };
        byProject.set(key, { ...group, items: [...group.items, board] });
      });
    return [...byProject]
      .map(([key, group]) => ({ key, ...group }))
      .sort((left, right) => left.project.localeCompare(right.project, 'pt-BR'));
  }, [boards, search]);

  return (
    <>
      <SearchField>
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Buscar quadro ou projeto" placeholder="Buscar quadro ou projeto" value={search} onChange={event => setSearch(event.target.value)} />
      </SearchField>
      <Groups>
        {groups.length === 0 && <p role="status">Nenhum quadro encontrado.</p>}
        {groups.map(({ key, project, items }) => (
          <section key={key} aria-label={project}>
            <h3>{project}</h3>
            <ul>
              {items.map(board => (
                <li key={board.id}>
                  <button type="button" aria-current={board.id === shownId ? 'true' : undefined} onClick={() => onPick(board.id)}>
                    {board.id === favoriteId && <Star size={14} role="img" aria-label="Favorito" />}
                    <span>{board.name}</span>
                    {board.id === shownId && <small>Em exibição</small>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </Groups>
    </>
  );
}
