import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarDays, Columns3, UserRound } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import { api } from '../../services/api';
import type { BacklogItem } from '../../types/scrum';
import { dueLabel } from '../../utils/dueLabel';
import { userDisplayLabel, type DisplayUser } from '../../utils/userDisplayName';
import { FavoriteBoardButton } from '../board/FavoriteBoardButton';
import { homeBoardTabs, resolveHomeBoard, setFavoriteBoard, showHomeBoard, useBoardPreferences } from '../board/boardPreferences';
import { compareKanbanWorkItems } from '../board/kanbanOrdering';
import { useBoardRealtime } from '../board/useBoardRealtime';
import { todayInBrazil } from '../time/myTime';
import { HomeBoardSwitcher } from './HomeBoardSwitcher';
import { Empty, Panel, PanelAction, PanelHeader, PanelMessage, PanelTools } from './HomePanel.styles';

// O detalhe da tarefa é pesado (editor de texto): só carrega quando a pessoa abre um card.
const TaskDetailDrawer = lazy(() => import('../../components/TaskDetailDrawer').then(module => ({ default: module.TaskDetailDrawer })));

const CARDS_PER_COLUMN = 5;
const TABPANEL_ID = 'home-board-tabpanel';

interface BoardSummary { id: string; name: string; projectId?: string | null }
interface BoardStage { id: string; name: string; position: number }
interface BoardCard {
  id: string;
  number?: number;
  boardId: string;
  stageId?: string | null;
  parentId?: string | null;
  sprintId?: string | null;
  kind: number;
  title: string;
  description?: string | null;
  priority: number;
  position: number;
  createdAt: string;
  responsibleId?: string | null;
  dueDate?: string | null;
  completedAt?: string | null;
  assignees?: Array<{ userId: string }>;
}

const Header = styled(PanelHeader)`
  .title{flex:1 1 auto;}
  h2,p{overflow-wrap:anywhere;}
  @media(max-width:520px){flex-wrap:wrap;.title{flex-basis:calc(100% - 30px);}}
`;
const Columns = styled.div`
  display:grid;grid-auto-columns:minmax(220px,1fr);grid-auto-flow:column;gap:12px;padding:14px 16px 16px;overflow-x:auto;
  @media(max-width:520px){grid-auto-columns:min(240px,78vw);}
`;
const Column = styled.section`
  display:grid;align-content:start;gap:8px;min-width:0;padding:10px;border-radius:${({ theme }) => theme.radius.lg};background:${({ theme }) => theme.color.surfaceSubtle};border:1px solid ${({ theme }) => theme.color.border};
  h3{display:flex;justify-content:space-between;gap:8px;color:${({ theme }) => theme.color.text};font-size:13px;overflow-wrap:anywhere;}
  h3 span{color:${({ theme }) => theme.color.textMutedAccessible};font-weight:700;}
  >p{color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};}
`;
const CardButton = styled.button`
  display:grid;gap:6px;width:100%;min-height:44px;padding:10px;text-align:left;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};
  background:${({ theme }) => theme.color.surface};color:${({ theme }) => theme.color.text};
  strong{font-size:13px;line-height:1.35;overflow-wrap:anywhere;}
  small{color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};}
  &:hover{border-color:${({ theme }) => theme.color.brand};}
`;
const CardMeta = styled.span`
  display:flex;flex-wrap:wrap;gap:4px 10px;color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};
  >span{display:inline-flex;min-width:0;align-items:center;gap:4px;overflow-wrap:anywhere;}
  svg{flex:0 0 auto;}
`;
const Due = styled.span<{ $late: boolean }>`color:${({ theme, $late }) => ($late ? theme.color.danger : 'inherit')};font-weight:${({ $late }) => ($late ? 700 : 400)};`;
const Picker = styled.div`
  display:grid;justify-items:center;gap:12px;max-width:460px;line-height:1.5;
  label{display:grid;gap:6px;width:100%;color:${({ theme }) => theme.color.text};font-weight:700;text-align:left;}
  select{width:100%;min-height:44px;padding:0 10px;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};background:${({ theme }) => theme.color.surface};color:${({ theme }) => theme.color.text};font-size:${({ theme }) => theme.fontSize.md};}
`;

interface Props { projects: Array<{ id: string; name: string }> }

/** Visão simplificada de um quadro no Início: o favorito (ou o mais usado) e a troca para os outros. */
export function FavoriteBoardPanel({ projects }: Props) {
  const preferences = useBoardPreferences();
  const boardsQuery = useQuery<BoardSummary[]>({ queryKey: ['boards'], queryFn: () => api.getBoards() });
  const boards = boardsQuery.data ?? [];
  const { board, isFavorite, isMostUsed, favoriteUnavailable } = resolveHomeBoard(boards, preferences);
  const projectName = (projectId?: string | null) => projects.find(project => project.id === projectId)?.name;
  const boardLabel = (item: BoardSummary) => [projectName(item.projectId), item.name].filter(Boolean).join(' / ');
  const named = (items: BoardSummary[]) => items.map(item => ({ ...item, projectName: projectName(item.projectId) }));
  const tabs = board ? homeBoardTabs(boards, preferences, board.id) : [];
  const switchable = tabs.length > 1;

  return (
    <Panel aria-labelledby="home-board">
      <Header>
        <Columns3 size={16} />
        <div className="title">
          <h2 id="home-board">{board ? board.name : 'Seu quadro'}</h2>
          <p>{board
            ? [projectName(board.projectId), isFavorite ? 'Quadro favorito' : isMostUsed && 'Quadro que você mais usa'].filter(Boolean).join(' · ')
            : 'O quadro favorito aparece aqui.'}</p>
        </div>
        {board && (
          <PanelTools>
            <FavoriteBoardButton boardId={board.id} />
            <PanelAction as={Link} to={`/boards/${board.id}`}>Abrir quadro<ArrowRight size={13} /></PanelAction>
          </PanelTools>
        )}
      </Header>

      {board && switchable && (
        <HomeBoardSwitcher
          panelId={TABPANEL_ID}
          boards={named(boards)}
          tabs={named(tabs)}
          shownId={board.id}
          favoriteId={preferences.favoriteBoardId}
          onShow={id => showHomeBoard(id)}
          onPick={id => showHomeBoard(id, { picked: !tabs.some(tab => tab.id === id) })}
        />
      )}

      {boardsQuery.isSuccess && favoriteUnavailable && (
        <PanelMessage role="status">
          Seu quadro favorito não está disponível: ele foi arquivado, excluído ou você perdeu o acesso.
          <PanelAction type="button" onClick={() => setFavoriteBoard(null)}>Desmarcar favorito</PanelAction>
        </PanelMessage>
      )}

      {board ? (
        <div {...(switchable && { role: 'tabpanel', id: TABPANEL_ID, 'aria-labelledby': `${TABPANEL_ID}-${board.id}` })}>
          <BoardPreview key={board.id} board={board} />
        </div>
      ) : boardsQuery.isError ? (
        <PanelMessage role="alert">
          Não foi possível carregar seus quadros.
          <PanelAction as={ActionButton} type="button" loadingLabel="Carregando quadros" onClick={() => boardsQuery.refetch()}>Tentar novamente</PanelAction>
        </PanelMessage>
      ) : boardsQuery.isPending ? <Empty role="status">Carregando seu quadro...</Empty> : (
        <Empty>
          {boards.length === 0 ? (
            <Picker>
              Nenhum quadro disponível ainda. Abra um projeto para começar.
              <PanelAction as={Link} to="/projects">Ver projetos</PanelAction>
            </Picker>
          ) : (
            <Picker>
              Escolha o quadro que você mais usa para acompanhar daqui. Também dá para marcar pela estrela ao lado do seletor de quadro.
              <label>
                Quadro favorito
                <select value="" onChange={event => { if (event.target.value) setFavoriteBoard(event.target.value); }}>
                  <option value="">Selecione um quadro</option>
                  {boards.map(item => <option key={item.id} value={item.id}>{boardLabel(item)}</option>)}
                </select>
              </label>
            </Picker>
          )}
        </Empty>
      )}
    </Panel>
  );
}

function BoardPreview({ board }: { board: BoardSummary }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<BoardCard | null>(null);
  const stagesQuery = useQuery<BoardStage[]>({ queryKey: ['stages', board.id], queryFn: () => api.getBoardStages(board.id) });
  const cardsQuery = useQuery<BoardCard[]>({ queryKey: ['home-board-cards', board.id], queryFn: () => api.getWorkItems(board.id) });
  const usersQuery = useQuery<DisplayUser[]>({
    queryKey: ['assignable-users', board.projectId],
    queryFn: () => api.getAssignableUsers(board.projectId!),
    enabled: Boolean(board.projectId),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['stages', board.id] });
    void queryClient.invalidateQueries({ queryKey: ['home-board-cards', board.id] });
  };
  useBoardRealtime(board.id, refresh);

  const stages = useMemo(
    () => [...(stagesQuery.data ?? [])].sort((left, right) => left.position - right.position),
    [stagesQuery.data]);
  const cardsByStage = useMemo(() => {
    const groups = new Map<string, BoardCard[]>();
    [...(cardsQuery.data ?? [])].sort((left, right) => compareKanbanWorkItems(left, right)).forEach(card => {
      if (!card.stageId) return;
      groups.set(card.stageId, [...(groups.get(card.stageId) ?? []), card]);
    });
    return groups;
  }, [cardsQuery.data]);
  const responsible = (card: BoardCard) => {
    const id = card.responsibleId ?? card.assignees?.[0]?.userId;
    const user = usersQuery.data?.find(candidate => candidate.id === id);
    return user ? userDisplayLabel(user) : null;
  };

  if ((stagesQuery.isError && !stagesQuery.data) || (cardsQuery.isError && !cardsQuery.data)) return (
    <PanelMessage role="alert">
      Não foi possível carregar este quadro.
      <PanelAction as={ActionButton} type="button" loadingLabel="Carregando quadro" onClick={() => Promise.all([stagesQuery.refetch(), cardsQuery.refetch()])}>Tentar novamente</PanelAction>
    </PanelMessage>
  );
  if (!stagesQuery.data || !cardsQuery.data) return <Empty role="status">Carregando quadro...</Empty>;
  if (stages.length === 0) return <Empty>Este quadro ainda não tem colunas.</Empty>;

  const today = todayInBrazil();
  return (
    <>
      <Columns role="region" aria-label={`Colunas do quadro ${board.name}`} tabIndex={0}>
        {stages.map(stage => {
          const cards = cardsByStage.get(stage.id) ?? [];
          return (
            <Column key={stage.id} aria-label={`Coluna ${stage.name}`}>
              <h3>{stage.name}<span aria-label={`${cards.length} card(s)`}>{cards.length}</span></h3>
              {cards.length === 0 && <p>Sem cards.</p>}
              {cards.slice(0, CARDS_PER_COLUMN).map(card => {
                const person = responsible(card);
                return (
                  <CardButton key={card.id} type="button" onClick={() => setSelected(card)}>
                    {card.number !== undefined && <small>#{card.number}</small>}
                    <strong>{card.title}</strong>
                    {(person || card.dueDate) && (
                      <CardMeta>
                        {person && <span><UserRound size={12} aria-hidden="true" />{person}</span>}
                        {card.dueDate && <Due $late={!card.completedAt && card.dueDate < today}><CalendarDays size={12} aria-hidden="true" />{dueLabel(card.dueDate)}</Due>}
                      </CardMeta>
                    )}
                  </CardButton>
                );
              })}
              {cards.length > CARDS_PER_COLUMN && <p>Mais {cards.length - CARDS_PER_COLUMN} no quadro.</p>}
            </Column>
          );
        })}
      </Columns>
      {selected && (
        <Suspense fallback={null}>
          <TaskDetailDrawer
            item={{
              id: selected.id,
              number: selected.number,
              boardId: selected.boardId,
              boardName: board.name,
              stageId: selected.stageId ?? undefined,
              stageName: stages.find(stage => stage.id === selected.stageId)?.name,
              parentId: selected.parentId ?? undefined,
              sprintId: selected.sprintId ?? undefined,
              kind: selected.kind,
              title: selected.title,
              description: selected.description ?? undefined,
              priority: selected.priority,
              responsibleId: selected.responsibleId ?? undefined,
              rank: selected.position,
              position: selected.position,
              dueDate: selected.dueDate ?? undefined,
              createdAt: selected.createdAt,
              assigneeIds: selected.assignees?.map(assignee => assignee.userId),
            } satisfies BacklogItem}
            projectKey="ITEM"
            onOpenChange={open => {
              if (open) return;
              setSelected(null);
              refresh();
              // O detalhe também lança e corrige horas, exibidas em Meu Tempo.
              void queryClient.invalidateQueries({ queryKey: ['my-weekly-time'] });
            }}
            onItemUpdated={refresh}
            onOpenSubtask={id => { void api.getWorkItemDetails(id).then(details => setSelected(details as BoardCard)); }}
          />
        </Suspense>
      )}
    </>
  );
}
