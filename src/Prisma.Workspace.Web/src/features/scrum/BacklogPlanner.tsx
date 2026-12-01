import { zodResolver } from '@hookform/resolvers/zod';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ExternalLink,
  GripVertical,
  Layers3,
  Link2,
  ListFilter,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation } from 'react-router-dom';
import styled from 'styled-components';
import { z } from 'zod';
import { TaskDetailDrawer } from '../../components/TaskDetailDrawer';
import { WorkItemKindSelector } from '../../components/WorkItemKindSelector';
import type { ProjectSummary } from '../../pages/Projects';
import { previewBacklog, previewMode, previewSprints } from '../../preview';
import { api } from '../../services/api';
import { WorkItemKind, kindMeta } from '../workItems/workItemKinds';
import type { BacklogItem, Sprint } from '../../types/scrum';
import { getItemDepth, kindNames, priorityNames } from '../../types/scrum';
import {
  defaultBacklogFilters,
  filterBacklogItems,
  getBacklogGroupLabel,
  getBacklogRelations,
  getEpicId,
  sortBacklogItems,
  type BacklogFilterState,
  type BacklogGroupBy,
} from './BacklogFilters';
import { flattenBacklogHierarchy, includeBacklogAncestors } from './BacklogHierarchy';
import { MethodStatusTag } from '../method-docs/MethodStatusTag';
import { useProjectMethodStatuses, type MethodItemStatus } from '../method-docs/useMethodDocuments';
import { useBacklogUrlState } from './useBacklogUrlState';
import { useUrlDraft } from './useUrlDraft';
import { subscribeBacklogScroll } from './BacklogScroll';
import { ActionButton } from '../../components/ActionButton';
import { useProjectAccess } from '../access/useAccess';

const Page = styled.section`
  padding: 20px 28px 40px;
  @media (max-width: 760px) { padding: 16px; }
`;

const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 14px;
  h2 { font-size: 18px; }
  p { margin-top: 4px; color: ${({ theme }) => theme.color.textMuted}; font-size: 13.5px; }
`;

const ToolbarActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

const SearchBox = styled.label`
  display: flex;
  min-width: 230px;
  min-height: 36px;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border: 1px solid ${({ theme }) => theme.color.border};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.color.surface};
  color: ${({ theme }) => theme.color.textMuted};
  input {
    min-width: 0;
    flex: 1;
    border: 0;
    outline: 0;
    background: transparent;
    color: ${({ theme }) => theme.color.text};
    font-size: 13.5px;
  }
`;

const Button = styled.button<{ $secondary?: boolean; $danger?: boolean }>`
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 11px;
  border: 1px solid ${({ $secondary, $danger, theme }) =>
    $secondary ? theme.color.border : $danger ? theme.color.danger : theme.color.brand};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ $secondary, $danger, theme }) =>
    $secondary ? theme.color.surface : $danger ? theme.color.danger : theme.color.brand};
  color: ${({ $secondary, theme }) => $secondary ? theme.color.text : theme.color.onBrand};
  font-size: 13px;
  font-weight: 800;
  &:disabled { cursor: not-allowed; opacity: .5; }
`;

const QuickAdd = styled.form`
  display: grid;
  grid-template-columns: 160px minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
  padding: 10px;
  border: 1px solid ${({ theme }) => theme.color.accentBlue};
  border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.surface};
  input {
    min-width: 0;
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid ${({ theme }) => theme.color.border};
    border-radius: ${({ theme }) => theme.radius.md};
    outline: 0;
    &:focus { border-color: ${({ theme }) => theme.color.accentBlue}; }
  }
  p { grid-column: 1 / -1; color: ${({ theme }) => theme.color.danger}; font-size: 13px; }
  @media (max-width: 600px) {
    grid-template-columns: 1fr;
  }
`;

const FilterBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px;
  border: 1px solid ${({ theme }) => theme.color.border};
  border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.surface};
`;

/**
 * A faixa de filtros abre recolhida a pedido do PO: seis campos empilhados empurravam a
 * lista para baixo mesmo quando ninguem estava filtrando. Recolhida, ela continua dizendo
 * quantos filtros estao ativos e mantem o botao de limpar, para filtro ligado nunca ficar
 * invisivel.
 */
const FilterToggle = styled.button<{ $aberto: boolean }>`
  display: inline-flex;
  height: 34px;
  align-items: center;
  gap: 6px;
  margin-right: 2px;
  padding: 0 8px;
  border: 0;
  border-radius: ${({ theme }) => theme.radius.md};
  background: transparent;
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;

  &:hover { background: ${({ theme }) => theme.color.neutral[100]}; }
  &:focus-visible { outline: 2px solid ${({ theme }) => theme.color.accentBlue}; outline-offset: 1px; }

  > svg:last-child {
    transition: transform .15s ease;
    transform: rotate(${({ $aberto }) => ($aberto ? '180deg' : '0deg')});
  }
  @media (prefers-reduced-motion: reduce) { > svg:last-child { transition: none; } }
`;

const FiltroAtivoSelo = styled.span`
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  background: ${({ theme }) => `color-mix(in srgb, ${theme.color.brand} 12%, transparent)`};
  color: ${({ theme }) => theme.color.brand};
  font-size: 11.5px;
  font-weight: 800;
`;

const SelectField = styled.label`
  display: grid;
  gap: 3px;
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  select {
    min-width: 112px;
    min-height: 30px;
    padding: 0 8px;
    border: 1px solid ${({ theme }) => theme.color.border};
    border-radius: ${({ theme }) => theme.radius.md};
    background: ${({ theme }) => theme.color.surface};
    color: ${({ theme }) => theme.color.text};
    font-size: 13px;
    font-weight: 650;
    text-transform: none;
  }
`;

const BulkBar = styled.div`
  position: sticky;
  z-index: 5;
  top: 8px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 9px 11px;
  border: 1px solid ${({ theme }) => theme.color.accentBlue};
  border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.surface};
  box-shadow: ${({ theme }) => theme.shadow.md};
  strong { margin-right: auto; color: ${({ theme }) => theme.color.brand}; font-size: 13.5px; }
  select {
    min-height: 32px;
    max-width: 210px;
    padding: 0 8px;
    border: 1px solid ${({ theme }) => theme.color.border};
    border-radius: ${({ theme }) => theme.radius.md};
    background: ${({ theme }) => theme.color.surface};
    color: ${({ theme }) => theme.color.text};
    font-size: 13px;
  }
`;

// A chave guarda desde antes a preferência de esconder a sprint; hoje ela recolhe a seção.
const CHAVE_SPRINT_RECOLHIDA = 'prisma_workspace_backlog_amplo';
const CHAVE_FILTROS_ABERTOS = 'prisma_workspace_backlog_filtros_abertos';

/** Uma lista só, em largura total: as seções dividem o mesmo cartão e o mesmo cabeçalho. */
const PlanningList = styled.div`
  min-width: 0;
  overflow: hidden;
  border: 1px solid ${({ theme }) => theme.color.border};
  border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.surface};
  box-shadow: ${({ theme }) => theme.shadow.sm};
`;

const Section = styled.section<{ $over?: boolean }>`
  min-width: 0;
  box-shadow: ${({ $over, theme }) => $over ? `inset 0 0 0 2px ${theme.color.accentBlue}` : 'none'};
  & + & { border-top: 1px solid ${({ theme }) => theme.color.border}; }
`;

const SectionTitle = styled.div`
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 7px;
`;

const PanelHeader = styled.header`
  display: flex;
  flex-wrap: wrap;
  min-height: 58px;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid ${({ theme }) => theme.color.border};
  background: ${({ theme }) => theme.color.neutral[50]};
  h3 { font-size: 15px; }
  p { margin-top: 3px; color: ${({ theme }) => theme.color.textMuted}; font-size: 12px; }
`;

const HeaderActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
`;

const SelectAll = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  input { accent-color: ${({ theme }) => theme.color.brand}; }
`;

const Count = styled.span`
  display: inline-flex;
  min-width: 26px;
  height: 24px;
  align-items: center;
  justify-content: center;
  padding: 0 7px;
  border-radius: ${({ theme }) => theme.radius.pill};
  background: ${({ theme }) => theme.color.neutral[200]};
  color: ${({ theme }) => theme.color.neutral[700]};
  font-size: 13px;
  font-weight: 800;
`;

const SprintSelect = styled.label`
  position: relative;
  display: flex;
  align-items: center;
  select {
    min-height: 32px;
    max-width: 190px;
    appearance: none;
    padding: 0 28px 0 9px;
    border: 1px solid ${({ theme }) => theme.color.border};
    border-radius: ${({ theme }) => theme.radius.md};
    background: ${({ theme }) => theme.color.surface};
    color: ${({ theme }) => theme.color.text};
    font-size: 13px;
    font-weight: 700;
  }
  svg { position: absolute; right: 8px; pointer-events: none; color: ${({ theme }) => theme.color.textMuted}; }
`;

const ColumnLegend = styled.div`
  display: grid;
  grid-template-columns: 26px 24px 64px minmax(180px, 1fr) 106px 68px 132px 92px;
  gap: 7px;
  padding: 7px 9px;
  border-bottom: 1px solid ${({ theme }) => theme.color.neutral[100]};
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  @media (max-width: 760px) { display: none; }
`;

const ItemList = styled.div`
  display: grid;
  min-height: 72px;
  gap: 5px;
  padding: 8px;
  overflow-x: auto;
`;

const GroupHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 4px 3px;
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 12px;
  font-weight: 850;
  letter-spacing: .04em;
  text-transform: uppercase;
`;

const ItemCard = styled.article<{ $dragging: boolean; $depth: number; $orphaned: boolean; $selected: boolean; $blocked: boolean }>`
  position: relative;
  display: grid;
  grid-template-columns: 26px 24px 64px minmax(180px, 1fr) 106px 68px 132px 92px;
  align-items: center;
  gap: 7px;
  min-height: 54px;
  width: ${({ $depth }) => `calc(100% - ${$depth * 30}px)`};
  margin-left: ${({ $depth }) => $depth * 30}px;
  padding: 5px 8px 5px 3px;
  border: 1px solid ${({ $selected, $blocked, theme }) =>
    $selected ? theme.color.accentBlue : $blocked ? '#F3C17A' : theme.color.neutral[100]};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ $selected, theme }) => $selected
    ? `color-mix(in srgb, ${theme.color.accentBlue} 5%, ${theme.color.surface})`
    : theme.color.surface};
  box-shadow: ${({ $dragging, theme }) => $dragging ? theme.shadow.md : 'none'};
  opacity: ${({ $dragging }) => $dragging ? .72 : 1};
  touch-action: none;
  &::before {
    content: '';
    display: ${({ $depth }) => $depth > 0 ? 'block' : 'none'};
    position: absolute;
    top: -6px;
    bottom: 50%;
    left: -19px;
    width: 14px;
    border-left: 2px ${({ $orphaned }) => $orphaned ? 'dashed' : 'solid'} ${({ $orphaned, theme }) => $orphaned ? '#D49A2A' : theme.color.neutral[300]};
    border-bottom: 2px ${({ $orphaned }) => $orphaned ? 'dashed' : 'solid'} ${({ $orphaned, theme }) => $orphaned ? '#D49A2A' : theme.color.neutral[300]};
    border-bottom-left-radius: 8px;
    pointer-events: none;
  }
  &:hover { border-color: ${({ theme }) => theme.color.neutral[300]}; }
  @media (max-width: 760px) {
    grid-template-columns: 26px 24px repeat(3, minmax(0, 1fr)) 34px;
    width: ${({ $depth }) => `calc(100% - ${$depth * 22}px)`};
    margin-left: ${({ $depth }) => $depth * 22}px;
    > .item-kind { display: none; }
    > .item-title { grid-column: 3 / 6; grid-row: 1; }
    > .item-priority { grid-column: 3; grid-row: 2; }
    > .item-points { grid-column: 4; grid-row: 2; }
    > .item-epic { grid-column: 5; grid-row: 2; }
    > .item-actions { grid-column: 6; grid-row: 1 / 3; }
  }
`;

const DragHandle = styled.button`
  display: grid;
  width: 26px;
  height: 34px;
  place-items: center;
  border-radius: ${({ theme }) => theme.radius.sm};
  color: ${({ theme }) => theme.color.neutral[400]};
  cursor: grab;
  &:active { cursor: grabbing; }
  &:hover { background: ${({ theme }) => theme.color.neutral[100]}; color: ${({ theme }) => theme.color.text}; }
`;

const Selection = styled.label`
  display: grid;
  width: 24px;
  height: 32px;
  place-items: center;
  input { width: 14px; height: 14px; accent-color: ${({ theme }) => theme.color.brand}; }
`;

// Cor vem da taxonomia (workItemKinds.ts): cada tipo tem a sua, nao tres para dez.
const Kind = styled.span<{ $kind: number }>`
  color: ${({ $kind }) => kindMeta($kind).color};
  font-size: 11px;
  font-weight: 850;
  text-transform: uppercase;
`;

const ArchivedTag = styled.span`
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: ${({ theme }) => theme.radius.pill};
  background: ${({ theme }) => theme.color.neutral[200]};
  color: ${({ theme }) => theme.color.neutral[700]};
  font-size: 10.5px;
  font-weight: 800;
  text-transform: uppercase;
`;

const InlineTitle = styled.label`
  min-width: 0;
  display: grid;
  gap: 2px;
  small { color: ${({ theme }) => theme.color.textMuted}; font-size: 11px; font-weight: 750; }
  input {
    width: 100%;
    min-width: 0;
    padding: 4px 5px;
    border: 1px solid transparent;
    border-radius: ${({ theme }) => theme.radius.sm};
    background: transparent;
    color: ${({ theme }) => theme.color.text};
    font-size: 13.5px;
    font-weight: 650;
    outline: 0;
    &:hover { border-color: ${({ theme }) => theme.color.neutral[200]}; }
    &:focus { border-color: ${({ theme }) => theme.color.accentBlue}; background: ${({ theme }) => theme.color.surface}; }
  }
`;

const InlineField = styled.label`
  display: grid;
  gap: 2px;
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 11px;
  font-weight: 700;
  select, input {
    width: 100%;
    min-width: 0;
    min-height: 29px;
    padding: 0 6px;
    border: 1px solid ${({ theme }) => theme.color.neutral[200]};
    border-radius: ${({ theme }) => theme.radius.sm};
    background: ${({ theme }) => theme.color.surface};
    color: ${({ theme }) => theme.color.text};
    font-size: 12px;
  }
`;

const ItemActions = styled.div`
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
`;

const RelationBadge = styled.span<{ $warning?: boolean; $blocking?: boolean }>`
  display: inline-flex;
  height: 24px;
  align-items: center;
  gap: 3px;
  padding: 0 5px;
  border-radius: ${({ theme }) => theme.radius.pill};
  background: ${({ $warning, $blocking }) => $warning ? '#FEF3C7' : $blocking ? '#E0F2FE' : '#F1F5F9'};
  color: ${({ $warning, $blocking, theme }) => $warning ? '#9A5B00' : $blocking ? '#0369A1' : theme.color.textMuted};
  font-size: 11px;
  font-weight: 800;
`;

const OpenButton = styled.button`
  display: grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border-radius: ${({ theme }) => theme.radius.sm};
  color: ${({ theme }) => theme.color.textMuted};
  &:hover { background: ${({ theme }) => theme.color.neutral[100]}; color: ${({ theme }) => theme.color.brand}; }
`;

const Empty = styled.div`
  display: grid;
  min-height: 72px;
  place-items: center;
  padding: 16px;
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 13.5px;
  line-height: 1.6;
  text-align: center;
`;

const ErrorBanner = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border-left: 3px solid ${({ theme }) => theme.color.danger};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => `color-mix(in srgb, ${theme.color.danger} 6%, ${theme.color.surface})`};
  color: ${({ theme }) => theme.color.danger};
  font-size: 13px;
  font-weight: 700;
`;

type InlinePatch = Partial<Pick<BacklogItem, 'title' | 'priority' | 'points'>> & {
  epicId?: string | null;
  updateEpic?: boolean;
};

interface SortableWorkItemProps {
  item: BacklogItem;
  allItems: BacklogItem[];
  epics: BacklogItem[];
  depth: number;
  hierarchyEnabled: boolean;
  orphaned: boolean;
  selected: boolean;
  saving: boolean;
  hasChildren: boolean;
  collapsed: boolean;
  contextOnly: boolean;
  showPoints: boolean;
  methodStatus?: MethodItemStatus;
  onToggleCollapsed: (itemId: string) => void;
  onToggle: (itemId: string) => void;
  onOpen: (item: BacklogItem) => void;
  onCommit: (item: BacklogItem, patch: InlinePatch) => Promise<void>;
  canEdit: boolean;
  canPlan: boolean;
}

function SortableWorkItem({
  item,
  allItems,
  epics,
  depth,
  hierarchyEnabled,
  orphaned,
  selected,
  saving,
  hasChildren,
  collapsed,
  contextOnly,
  showPoints,
  methodStatus,
  onToggleCollapsed,
  onToggle,
  onOpen,
  onCommit,
  canEdit,
  canPlan,
}: SortableWorkItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !canPlan });
  const [title, setTitle] = useState(item.title);
  const [points, setPoints] = useState(item.points?.toString() ?? '');
  const relations = getBacklogRelations(item);
  const epicId = getEpicId(item, allItems) ?? '';
  const dependencyTitle = relations.dependencies
    .map((link) => `#${link.relatedNumber} ${link.relatedTitle}${link.isOpen ? '' : ' (concluída)'}`)
    .join('\n');
  const blockingTitle = relations.blocking
    .map((link) => `#${link.relatedNumber} ${link.relatedTitle}`)
    .join('\n');
  const visualDepth = depth > 0 ? depth : orphaned ? 1 : 0;

  useEffect(() => setTitle(item.title), [item.title]);
  useEffect(() => setPoints(item.points?.toString() ?? ''), [item.points]);

  const commitTitle = () => {
    const normalized = title.trim();
    if (!normalized) { setTitle(item.title); return; }
    if (normalized !== item.title) void onCommit(item, { title: normalized });
  };
  const commitPoints = () => {
    const parsed = Number(points);
    if (points.trim() !== '' && !Number.isFinite(parsed)) { setPoints(item.points?.toString() ?? ''); return; }
    const next = points.trim() === '' ? undefined : Math.max(0, Math.round(parsed));
    if (next !== item.points) void onCommit(item, { points: next });
  };

  return (
    <ItemCard
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      $dragging={isDragging}
      $depth={visualDepth}
      $orphaned={orphaned}
      role={hierarchyEnabled ? 'treeitem' : undefined}
      aria-level={hierarchyEnabled ? visualDepth + 1 : undefined}
      aria-expanded={hierarchyEnabled && hasChildren ? !collapsed : undefined}
      data-testid="backlog-item"
      data-work-item-id={item.id}
      data-parent-id={item.parentId ?? ''}
      data-hierarchy-depth={visualDepth}
      data-hierarchy-state={orphaned ? 'orphan' : visualDepth > 0 ? 'child' : 'root'}
      $selected={selected}
      $blocked={relations.blocked}
    >
      <DragHandle {...attributes} {...listeners} disabled={!canPlan} aria-label={`Mover ${item.title}`} title="Arrastar item">
        <GripVertical size={14} />
      </DragHandle>
      <Selection title="Selecionar item">
        <input type="checkbox" checked={selected} onChange={() => onToggle(item.id)} aria-label={`Selecionar ${item.title}`} />
      </Selection>
      <Kind className="item-kind" $kind={item.kind} title={kindMeta(item.kind).description}>
        {kindMeta(item.kind).label}
        {item.isArchived && <> <ArchivedTag>Arquivada</ArchivedTag></>}
      </Kind>
      <InlineTitle className="item-title">
        <small>#{item.number ?? '—'} · {saving ? 'Salvando...' : item.boardName}<MethodStatusTag status={methodStatus} /></small>
        <input
          aria-label={`Título de ${item.title}`}
          readOnly={!canEdit}
          value={title}
          maxLength={500}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') { setTitle(item.title); event.currentTarget.blur(); }
          }}
        />
      </InlineTitle>
      <InlineField className="inline-field item-priority">
        <span>Prioridade</span>
        <select
          aria-label={`Prioridade de ${item.title}`}
          disabled={!canEdit}
          value={item.priority}
          onChange={(event) => void onCommit(item, { priority: Number(event.target.value) })}
        >
          {[0, 1, 2, 3].map((priority) => <option key={priority} value={priority}>{priorityNames[priority]}</option>)}
        </select>
      </InlineField>
      {showPoints && <InlineField className="inline-field item-points">
        <span>Pontos</span>
        <input
          aria-label={`Story points de ${item.title}`}
          readOnly={!canEdit}
          type="number"
          min="0"
          step="1"
          value={points}
          onChange={(event) => setPoints(event.target.value)}
          onBlur={commitPoints}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
        />
      </InlineField>}
      <InlineField className="inline-field item-epic">
        <span>Épico</span>
        <select
          aria-label={`Épico de ${item.title}`}
          value={item.kind === 1 ? item.id : epicId}
          disabled={item.kind === 1 || !canEdit}
          onChange={(event) => void onCommit(item, {
            epicId: event.target.value || null,
            updateEpic: true,
          })}
        >
          {item.kind === 1
            ? <option value={item.id}>Épico raiz</option>
            : <><option value="">Sem épico</option>{epics.map((epic) => <option key={epic.id} value={epic.id}>{epic.title}</option>)}</>}
        </select>
      </InlineField>
      <ItemActions className="item-actions">
        {orphaned && <RelationBadge $warning title="Subtarefa sem item pai disponível">sem pai</RelationBadge>}
        {contextOnly && <RelationBadge title="Ancestral exibido para contextualizar o resultado">contexto</RelationBadge>}
        {hasChildren && (
          <OpenButton
            type="button"
            data-testid="backlog-toggle-children"
            aria-label={`${collapsed ? 'Expandir' : 'Recolher'} ${item.title}`}
            title={collapsed ? 'Expandir subtarefas' : 'Recolher subtarefas'}
            onClick={() => onToggleCollapsed(item.id)}
          >
            {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </OpenButton>
        )}
        {relations.blocked && (
          <RelationBadge $warning title={dependencyTitle || 'Dependência pendente'}>
            <AlertTriangle size={11} />{relations.dependencies.length || 1}
          </RelationBadge>
        )}
        {!relations.blocked && relations.dependencies.length > 0 && (
          <RelationBadge title={dependencyTitle}><Link2 size={10} />{relations.dependencies.length}</RelationBadge>
        )}
        {relations.blocking.length > 0 && (
          <RelationBadge $blocking title={`Bloqueia:\n${blockingTitle}`}>
            <Layers3 size={10} />{relations.blocking.length}
          </RelationBadge>
        )}
        <OpenButton onClick={() => onOpen(item)} title="Abrir detalhes" aria-label={`Abrir detalhes de ${item.title}`}>
          <ExternalLink size={13} />
        </OpenButton>
      </ItemActions>
    </ItemCard>
  );
}

/**
 * Com as seções empilhadas, o alvo é o que está sob o ponteiro. Fora de qualquer alvo, ou
 * pelo teclado (sem ponteiro), vale o mais próximo.
 */
const detectarAlvo: CollisionDetection = (args) => {
  const sobPonteiro = pointerWithin(args);
  return sobPonteiro.length > 0 ? sobPonteiro : closestCenter(args);
};

interface BacklogSectionProps {
  id: string;
  title: string;
  subtitle: string;
  items: BacklogItem[];
  allItems: BacklogItem[];
  epics: BacklogItem[];
  groupBy: BacklogGroupBy;
  selectedIds: Set<string>;
  savingIds: Set<string>;
  headerAction?: React.ReactNode;
  /** Seção que recolhe: continua recebendo itens arrastados enquanto está fechada. */
  collapse?: { collapsed: boolean; label: string; onToggle: () => void };
  emptyText: string;
  hierarchy?: boolean;
  onToggle: (itemId: string) => void;
  onToggleAll: (itemIds: string[]) => void;
  onOpen: (item: BacklogItem) => void;
  onCommit: (item: BacklogItem, patch: InlinePatch) => Promise<void>;
  canEdit: boolean;
  canPlan: boolean;
  collapsedIds: Set<string>;
  onToggleCollapsed: (itemId: string) => void;
  matchedIds: Set<string>;
  showPoints: boolean;
  /** Status da HU/épico do método por item (etiqueta na linha); vazio fora do método. */
  methodStatuses?: ReadonlyMap<string, MethodItemStatus>;
}

function BacklogSection({
  id,
  title,
  subtitle,
  items,
  allItems,
  epics,
  groupBy,
  selectedIds,
  savingIds,
  headerAction,
  collapse,
  emptyText,
  hierarchy,
  onToggle,
  onToggleAll,
  onOpen,
  onCommit,
  canEdit,
  canPlan,
  collapsedIds,
  onToggleCollapsed,
  matchedIds,
  showPoints,
  methodStatuses,
}: BacklogSectionProps) {
  const { isOver, setNodeRef } = useDroppable({ id });
  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));

  return (
    <Section ref={setNodeRef} $over={isOver} aria-label={title}>
      <PanelHeader>
        <SectionTitle>
          {collapse && (
            <OpenButton
              type="button"
              aria-expanded={!collapse.collapsed}
              aria-label={collapse.label}
              title={collapse.label}
              onClick={collapse.onToggle}
            >
              {collapse.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
            </OpenButton>
          )}
          <div><h3>{title}</h3><p>{subtitle}</p></div>
        </SectionTitle>
        <HeaderActions>
          <SelectAll><input type="checkbox" checked={allSelected} disabled={items.length === 0} onChange={() => onToggleAll(items.map((item) => item.id))} />Todos</SelectAll>
          {headerAction}
          <Count>{items.length}</Count>
        </HeaderActions>
      </PanelHeader>
      {!collapse?.collapsed && <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
        <ItemList role={hierarchy && groupBy === 'none' ? 'tree' : undefined} data-testid={`${id}-panel`}>
          {items.length === 0 ? <Empty>{emptyText}</Empty> : items.map((item, index) => {
            const group = getBacklogGroupLabel(item, allItems, groupBy);
            const previousGroup = index > 0 ? getBacklogGroupLabel(items[index - 1], allItems, groupBy) : undefined;
            const hierarchyEnabled = Boolean(hierarchy && groupBy === 'none');
            const depth = hierarchyEnabled ? getItemDepth(item, allItems) : 0;
            const orphaned = hierarchyEnabled && item.kind === 6
              && (!item.parentId || !allItems.some(candidate => candidate.id === item.parentId));
            return (
              <div key={item.id}>
                {groupBy !== 'none' && group !== previousGroup && <GroupHeader><Layers3 size={11} />{group}</GroupHeader>}
                <SortableWorkItem
                  item={item}
                  allItems={allItems}
                  epics={epics}
                  depth={depth}
                  hierarchyEnabled={hierarchyEnabled}
                  orphaned={orphaned}
                  selected={selectedIds.has(item.id)}
                  saving={savingIds.has(item.id)}
                  hasChildren={Boolean(hierarchy && groupBy === 'none'
                    && allItems.some(candidate => candidate.parentId === item.id))}
                  collapsed={collapsedIds.has(item.id)}
                  contextOnly={!matchedIds.has(item.id)}
                  showPoints={showPoints}
                  methodStatus={methodStatuses?.get(item.id)}
                  onToggleCollapsed={onToggleCollapsed}
                  onToggle={onToggle}
                  onOpen={onOpen}
                  onCommit={onCommit}
                  canEdit={canEdit}
                  canPlan={canPlan}
                />
              </div>
            );
          })}
        </ItemList>
      </SortableContext>}
    </Section>
  );
}

const quickSchema = z.object({
  title: z.string().trim().min(1, 'Digite um título.').max(500),
  kind: z.number(),
});
type QuickForm = z.infer<typeof quickSchema>;

interface BacklogPlannerProps { project: Omit<ProjectSummary, 'methodology'>; }

export function BacklogPlanner({ project }: BacklogPlannerProps) {
  const can = useProjectAccess(project.id);
  const queryClient = useQueryClient();
  const location = useLocation();
  const showPoints = true;
  const [items, setItems] = useState<BacklogItem[]>([]);
  const { state: urlState, update: updateUrl, params: searchParams, updateParams } = useBacklogUrlState();
  const { filters, groupBy, selectedIds: requestedSelectedIds, collapsedIds, sprintId: requestedSprintId } = urlState;
  const setSelectedSprintId = (value: React.SetStateAction<string>) => updateUrl('sprintId', value);
  const setFilters = (value: React.SetStateAction<BacklogFilterState>) => updateUrl('filters', value);
  const setGroupBy = (value: React.SetStateAction<BacklogGroupBy>) => updateUrl('groupBy', value);
  const setSelectedIds = (value: React.SetStateAction<Set<string>>) => updateUrl('selectedIds', value);
  const setCollapsedIds = (value: React.SetStateAction<Set<string>>) => updateUrl('collapsedIds', value);
  const commitSearch = useCallback((search: string) => updateUrl('filters', (current) => ({ ...current, search })), [updateUrl]);
  const searchField = useUrlDraft(filters.search, commitSearch);
  const clearFilters = () => { searchField.replace(''); setFilters(defaultBacklogFilters); setGroupBy('none'); };
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [sprintRecolhida, setSprintRecolhida] = useState(() => {
    try { return localStorage.getItem(CHAVE_SPRINT_RECOLHIDA) === 'true'; } catch { return false; }
  });
  const [filtrosAbertos, setFiltrosAbertos] = useState(() => {
    try { return localStorage.getItem(CHAVE_FILTROS_ABERTOS) === 'true'; } catch { return false; }
  });
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [error, setError] = useState('');
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // A chave inclui includeArchived: arquivadas vêm em outra consulta, e sem isso o
  // cache devolveria a lista sem elas ao ligar o filtro.
  const backlogQuery = useQuery<BacklogItem[]>({
    queryKey: ['project-backlog', project.id, filters.includeArchived],
    retry: false,
    // Mover o card no Kanban pode colocá-lo na sprint: voltar ao backlog sempre relê.
    refetchOnMount: 'always',
    queryFn: async () => {
      try { return await api.getProjectBacklog(project.id, filters.includeArchived); }
      catch { return previewMode ? previewBacklog : []; }
    },
  });
  const methodStatuses = useProjectMethodStatuses(previewMode ? undefined : project.id);
  const sprintQuery = useQuery<Sprint[]>({
    queryKey: ['project-sprints', project.id],
    retry: false,
    queryFn: async () => {
      try { return await api.getProjectSprints(project.id); }
      catch { return previewMode ? previewSprints : []; }
    },
  });

  useEffect(() => { if (backlogQuery.data) setItems(backlogQuery.data); }, [backlogQuery.data]);
  // Sprint encerrada não recebe itens (sprints.md, regra 11): só as abertas entram no planejamento.
  const openSprints = useMemo(() => (sprintQuery.data ?? []).filter((sprint) => sprint.status < 3), [sprintQuery.data]);
  const selectedSprintId = openSprints.some(sprint => sprint.id === requestedSprintId)
    ? requestedSprintId
    : openSprints.find(sprint => sprint.status === 2)?.id ?? openSprints[0]?.id ?? '';

  const selectedSprint = openSprints.find((sprint) => sprint.id === selectedSprintId);
  const epics = useMemo(() => items.filter((item) => item.kind === 1).sort((left, right) => left.rank - right.rank), [items]);
  const boards = useMemo(() => Array.from(new Map(items.map((item) => [item.boardId, item.boardName])).entries()), [items]);
  const filteredItems = useMemo(() => filterBacklogItems(items, filters), [items, filters]);
  const contextualItems = useMemo(
    () => includeBacklogAncestors(filteredItems, items),
    [filteredItems, items],
  );
  const matchedIds = useMemo(() => new Set(filteredItems.map(item => item.id)), [filteredItems]);
  const filterActive = filters.search.trim().length > 0
    || filters.kind !== 'all'
    || filters.priority !== 'all'
    || filters.boardId !== 'all'
    || filters.relation !== 'all'
    || filters.includeArchived;
  const contextualBacklogItems = useMemo(
    () => contextualItems.filter(item => !item.sprintId),
    [contextualItems],
  );
  const contextualSprintItems = useMemo(
    () => contextualItems.filter(item => selectedSprintId !== '' && item.sprintId === selectedSprintId),
    [contextualItems, selectedSprintId],
  );
  const backlogHierarchy = useMemo(
    () => flattenBacklogHierarchy(
      contextualBacklogItems,
      items,
      filterActive ? new Set<string>() : collapsedIds,
    ),
    [collapsedIds, contextualBacklogItems, filterActive, items],
  );
  const backlogItems = useMemo(
    () => groupBy === 'none'
      ? backlogHierarchy.items
      : sortBacklogItems(contextualBacklogItems, items, groupBy),
    [backlogHierarchy.items, contextualBacklogItems, groupBy, items],
  );
  const sprintItems = useMemo(
    () => sortBacklogItems(contextualSprintItems, items, groupBy),
    [contextualSprintItems, groupBy, items],
  );
  const selectedIds = new Set(items.filter(item => requestedSelectedIds.has(item.id)).map(item => item.id));
  const selectedItems = items.filter((item) => selectedIds.has(item.id));
  const selectedItem = items.find((item) => item.id === searchParams.get('item')) ?? null;
  const activeFilterCount = [filters.kind, filters.priority, filters.boardId]
    .filter((value) => value !== 'all').length + (filters.relation === 'all' ? 0 : 1) + (filters.search ? 1 : 0) + (filters.includeArchived ? 1 : 0);

  const openItem = (item: BacklogItem) => {
    updateParams(next => { next.set('item', item.id); return next; });
  };
  const closeItem = () => {
    updateParams(next => { next.delete('item'); return next; });
    void queryClient.invalidateQueries({ queryKey: ['project-backlog', project.id] });
  };
  const toggleItem = (itemId: string) => setSelectedIds((current) => {
    const next = new Set(current);
    if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
    return next;
  });
  const toggleAll = (itemIds: string[]) => setSelectedIds((current) => {
    const next = new Set(current);
    const allSelected = itemIds.length > 0 && itemIds.every((id) => next.has(id));
    itemIds.forEach((id) => allSelected ? next.delete(id) : next.add(id));
    return next;
  });
  const toggleCollapsed = (itemId: string) => setCollapsedIds(current => {
    const next = new Set(current);
    if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
    return next;
  });

  const commitItem = async (item: BacklogItem, patch: InlinePatch) => {
    const updated: BacklogItem = {
      ...item,
      ...patch,
      parentId: patch.updateEpic ? patch.epicId ?? undefined : item.parentId,
    };
    setError('');
    setItems((current) => current.map((candidate) => candidate.id === item.id ? updated : candidate));
    setSavingIds((current) => new Set(current).add(item.id));
    try {
      if (!previewMode) {
        await api.updateBacklogItem(project.id, item.id, {
          title: updated.title,
          priority: updated.priority,
          points: updated.points ?? null,
          epicId: patch.updateEpic ? patch.epicId ?? null : null,
          updateEpic: patch.updateEpic ?? false,
        });
        await queryClient.invalidateQueries({ queryKey: ['project-backlog', project.id] });
      }
    } catch (caught) {
      setItems((current) => current.map((candidate) => candidate.id === item.id ? item : candidate));
      setError(caught instanceof Error ? caught.message : 'Não foi possível atualizar o item.');
    } finally {
      setSavingIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  };

  const planItems = async (workItemIds: string[], sprintId: string | null) => {
    if (workItemIds.length === 0) return;
    if (sprintId === '' || (sprintId && !selectedSprint)) {
      setError('Selecione uma sprint válida para planejar os itens.');
      return;
    }
    const previous = items;
    setError('');
    setItems((current) => current.map((item) => workItemIds.includes(item.id)
      ? { ...item, sprintId: sprintId ?? undefined }
      : item));
    try {
      if (!previewMode) await api.planSprint(project.id, sprintId, workItemIds);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project-backlog', project.id] }),
        queryClient.invalidateQueries({ queryKey: ['project-sprints', project.id] }),
      ]);
    } catch (caught) {
      setItems(previous);
      setError(caught instanceof Error ? caught.message : 'Não foi possível atualizar o planejamento.');
    }
  };

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || !can.canScheduleSprint) return;
    const activeItem = items.find((item) => item.id === active.id);
    if (!activeItem) return;
    const overItem = items.find((item) => item.id === over.id);
    const targetSprintId = over.id === 'sprint-drop'
      ? selectedSprintId
      : over.id === 'backlog-drop'
        ? undefined
        : overItem?.sprintId;
    const movingIds = selectedIds.has(activeItem.id)
      ? selectedItems.map((item) => item.id)
      : [activeItem.id];

    if ((activeItem.sprintId ?? undefined) !== (targetSprintId ?? undefined)) {
      await planItems(movingIds, targetSprintId ?? null);
      return;
    }

    if (can.canPlanBacklog && !activeItem.sprintId && overItem && !overItem.sprintId) {
      if (groupBy !== 'none') {
        setError('Desative o agrupamento para priorizar por arraste.');
        return;
      }
      const previous = items;
      const ordered = items.filter((item) => !item.sprintId).sort((left, right) => left.rank - right.rank);
      const oldIndex = ordered.findIndex((item) => item.id === active.id);
      const newIndex = ordered.findIndex((item) => item.id === over.id);
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
      const reordered = arrayMove(ordered, oldIndex, newIndex)
        .map((item, index) => ({ ...item, rank: (index + 1) * 1000 }));
      const byId = new Map(reordered.map((item) => [item.id, item]));
      setItems((current) => current.map((item) => byId.get(item.id) ?? item));
      try {
        if (!previewMode) await api.reorderBacklog(project.id, reordered.map((item) => item.id));
        await queryClient.invalidateQueries({ queryKey: ['project-backlog', project.id] });
      } catch (caught) {
        setItems(previous);
        setError(caught instanceof Error ? caught.message : 'Não foi possível reordenar o backlog.');
      }
    }
  };

  const { register, handleSubmit, reset, setValue, watch, formState: { errors, isSubmitting } } = useForm<QuickForm>({
    resolver: zodResolver(quickSchema),
    defaultValues: { title: '', kind: WorkItemKind.Task },
  });
  const quickKind = watch('kind') ?? WorkItemKind.Task;
  const createItem = async ({ title, kind }: QuickForm) => {
    const board = project.boards[0];
    if (!board) { setError('Crie um quadro antes de adicionar itens.'); return; }
    const nextRank = Math.max(0, ...items.map((item) => item.rank || 0)) + 1000;
    try {
      const id = previewMode ? `preview-${Date.now()}` : await api.createWorkItem({
        boardId: board.id,
        title,
        kind: kind ?? WorkItemKind.Task,
        priority: 1,
        position: nextRank,
      });
      if (previewMode) setItems((current) => [...current, {
        id,
        boardId: board.id,
        boardName: board.name,
        kind: kind ?? WorkItemKind.Task,
        title,
        priority: 1,
        rank: nextRank,
        createdAt: new Date().toISOString(),
        links: [],
        isBlocked: false,
      }]);
      else await queryClient.invalidateQueries({ queryKey: ['project-backlog', project.id] });
      reset({ title: '', kind: WorkItemKind.Task });
      setShowQuickAdd(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível criar o item.');
    }
  };

  useEffect(() => {
    try { localStorage.setItem(CHAVE_SPRINT_RECOLHIDA, String(sprintRecolhida)); } catch { /* preferencia e conveniencia */ }
  }, [sprintRecolhida]);

  useEffect(() => {
    try { localStorage.setItem(CHAVE_FILTROS_ABERTOS, String(filtrosAbertos)); } catch { /* idem */ }
  }, [filtrosAbertos]);

  const restoredScroll = useRef<string | null>(null);
  useEffect(() => {
    if (!backlogQuery.data || backlogQuery.data !== items) return;
    if (window.location.pathname + window.location.search !== location.pathname + location.search) return;
    const target = `${project.id}:${urlState.scrollY}`;
    if (restoredScroll.current === target) return;
    restoredScroll.current = target;
    if (window.scrollY !== urlState.scrollY) window.scrollTo({ top: urlState.scrollY, behavior: 'instant' });
  }, [backlogQuery.data, items, project.id, urlState.scrollY, location.pathname, location.search]);
  useEffect(() => {
    // A lista temporariamente curta pode emitir scroll0 antes de a posição salva ser restaurada.
    if (!backlogQuery.data || backlogQuery.data !== items) return;
    return subscribeBacklogScroll(location.pathname + location.search, position => updateUrl('scrollY', position));
  }, [backlogQuery.data, items, location.pathname, location.search, updateUrl]);

  const backlogPoints = backlogItems.reduce((sum, item) => sum + (item.points ?? 0), 0);


  return (
    <Page>
      <Toolbar>
        <div><h2>Planejamento do backlog</h2><p>{backlogItems.length} itens visíveis{showPoints?` · ${backlogPoints} pontos não planejados`:''}</p></div>
        <ToolbarActions>
          <SearchBox><Search size={14} /><input aria-label="Pesquisar backlog" placeholder="Número, título, quadro ou solicitante" value={searchField.value} onChange={(event) => searchField.change(event.target.value)} onBlur={searchField.flush} /></SearchBox>
          {can.canCreateTasks && <Button onClick={() => setShowQuickAdd((current) => !current)}><Plus size={14} />Novo item</Button>}
        </ToolbarActions>
      </Toolbar>

      {showQuickAdd && can.canCreateTasks && (
        <QuickAdd onSubmit={handleSubmit(createItem)}>
          <WorkItemKindSelector
            ariaLabel="Tipo de item"
            value={quickKind}
            onChange={(nextKind) => setValue('kind', nextKind)}
          />
          <input autoFocus aria-label="Título do novo item" placeholder="Digite somente o título e pressione Enter" {...register('title')} />
          <Button as={ActionButton} type="submit" loading={isSubmitting} loadingLabel="Adicionando item"><Sparkles size={14} />Adicionar</Button>
          {errors.title && <p>{errors.title.message}</p>}
        </QuickAdd>
      )}

      <FilterBar>
        <FilterToggle
          type="button"
          $aberto={filtrosAbertos}
          aria-expanded={filtrosAbertos}
          onClick={() => setFiltrosAbertos((atual) => !atual)}
        >
          <ListFilter size={13} />Filtros
          <ChevronDown size={13} />
        </FilterToggle>
        {activeFilterCount > 0 && (
          <FiltroAtivoSelo>{activeFilterCount} ativo{activeFilterCount > 1 ? 's' : ''}</FiltroAtivoSelo>
        )}
        {!filtrosAbertos && activeFilterCount > 0 && (
          <Button $secondary onClick={clearFilters}>
            <RotateCcw size={13} />Limpar filtros
          </Button>
        )}
        {filtrosAbertos && <>
        <SelectField>Tipo<select value={filters.kind} onChange={(event) => setFilters((current) => ({ ...current, kind: event.target.value }))}><option value="all">Todos</option>{Object.entries(kindNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></SelectField>
        <SelectField>Prioridade<select value={filters.priority} onChange={(event) => setFilters((current) => ({ ...current, priority: event.target.value }))}><option value="all">Todas</option>{[0, 1, 2, 3].map((priority) => <option key={priority} value={priority}>{priorityNames[priority]}</option>)}</select></SelectField>
        <SelectField>Quadro<select value={filters.boardId} onChange={(event) => setFilters((current) => ({ ...current, boardId: event.target.value }))}><option value="all">Todos</option>{boards.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></SelectField>
        <SelectField>Arquivadas<select aria-label="Mostrar tarefas arquivadas" value={filters.includeArchived ? 'yes' : 'no'} onChange={(event) => setFilters((current) => ({ ...current, includeArchived: event.target.value === 'yes' }))}><option value="no">Ocultar</option><option value="yes">Mostrar</option></select></SelectField>
        <SelectField>Relações<select value={filters.relation} onChange={(event) => setFilters((current) => ({ ...current, relation: event.target.value as BacklogFilterState['relation'] }))}><option value="all">Todas</option><option value="blocked">Bloqueados</option><option value="dependencies">Com dependências</option><option value="unparented">Sem épico</option></select></SelectField>
        <SelectField>Agrupar por<select value={groupBy} onChange={(event) => setGroupBy(event.target.value as BacklogGroupBy)}><option value="none">Sem agrupamento</option><option value="epic">Épico</option><option value="kind">Tipo</option><option value="priority">Prioridade</option><option value="board">Quadro</option></select></SelectField>
        <Button $secondary onClick={clearFilters} disabled={activeFilterCount === 0 && groupBy === 'none'}><RotateCcw size={12} />Limpar</Button>
        </>}
      </FilterBar>

      {selectedIds.size > 0 && can.canScheduleSprint && (
        <BulkBar>
          <strong>{selectedIds.size} item(ns) selecionado(s)</strong>
          <select aria-label="Sprint para ação em massa" value={selectedSprintId} onChange={(event) => setSelectedSprintId(event.target.value)}>
            {openSprints.map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
          </select>
          <Button as={ActionButton} loadingLabel="Movendo para a sprint" onClick={() => planItems(selectedItems.map((item) => item.id), selectedSprintId)} disabled={!selectedSprintId}>Mover para sprint</Button>
          <Button as={ActionButton} $secondary loadingLabel="Retornando ao backlog" onClick={() => planItems(selectedItems.map((item) => item.id), null)}>Retornar ao backlog</Button>
          <Button $secondary onClick={() => setSelectedIds(new Set())} aria-label="Limpar seleção"><X size={13} />Limpar</Button>
        </BulkBar>
      )}

      {error && <ErrorBanner role="alert"><AlertCircle size={15} />{error}</ErrorBanner>}
      {backlogHierarchy.errors.length > 0 && (
        <ErrorBanner role="alert"><AlertCircle size={15} />{backlogHierarchy.errors[0]}</ErrorBanner>
      )}

      <DndContext sensors={sensors} collisionDetection={detectarAlvo} onDragEnd={handleDragEnd}>
        <PlanningList>
          <ColumnLegend><span /><span /><span>Tipo</span><span>Item</span><span>Prioridade</span><span>{showPoints?'Pontos':''}</span><span>Épico</span><span>Relações</span></ColumnLegend>
          <BacklogSection
            id="sprint-drop"
            title={selectedSprint?.name ?? 'Sprint'}
            subtitle={selectedSprint ? selectedSprint.goal || 'Sprint em planejamento' : 'Nenhuma sprint planejada ou ativa'}
            items={sprintItems}
            allItems={items}
            epics={epics}
            groupBy={groupBy}
            selectedIds={selectedIds}
            savingIds={savingIds}
            emptyText={selectedSprint
              ? 'Arraste ou selecione itens do backlog para planejar esta sprint.'
              : 'Crie uma sprint na aba Sprints para planejar os itens do backlog.'}
            onToggle={toggleItem}
            onToggleAll={toggleAll}
            onOpen={openItem}
            onCommit={commitItem}
            canEdit={can.canPlanBacklog}
            canPlan={can.canScheduleSprint}
            collapsedIds={new Set<string>()}
            onToggleCollapsed={toggleCollapsed}
            matchedIds={matchedIds}
            showPoints={showPoints}
            methodStatuses={methodStatuses}
            collapse={{
              collapsed: sprintRecolhida,
              label: sprintRecolhida ? 'Expandir sprint' : 'Recolher sprint',
              onToggle: () => setSprintRecolhida((atual) => !atual),
            }}
            headerAction={openSprints.length > 0 && (
              <SprintSelect>
                <select aria-label="Sprint de planejamento" value={selectedSprintId} onChange={(event) => setSelectedSprintId(event.target.value)}>
                  {openSprints.map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
                </select>
                <ChevronDown size={12} />
              </SprintSelect>
            )}
          />
          <BacklogSection
            id="backlog-drop"
            title="Product backlog"
            subtitle={can.isLoaded && !can.canPlanBacklog ? 'Ordem definida por quem planeja o projeto' : groupBy === 'none' ? 'Arraste para priorizar ou planejar na sprint' : 'Agrupado; desative o agrupamento para priorizar'}
            items={backlogItems}
            allItems={items}
            epics={epics}
            groupBy={groupBy}
            selectedIds={selectedIds}
            savingIds={savingIds}
            emptyText="Nenhum item corresponde aos filtros. Crie uma demanda ou limpe os filtros."
            hierarchy
            onToggle={toggleItem}
            onToggleAll={toggleAll}
            onOpen={openItem}
            onCommit={commitItem}
            canEdit={can.canPlanBacklog}
            canPlan={can.canScheduleSprint}
            collapsedIds={filterActive ? new Set<string>() : collapsedIds}
            onToggleCollapsed={toggleCollapsed}
            matchedIds={matchedIds}
            showPoints={showPoints}
            methodStatuses={methodStatuses}
          />
        </PlanningList>
      </DndContext>

      {backlogQuery.isLoading && <Empty><ChevronsUpDown size={20} />Carregando backlog...</Empty>}
      <TaskDetailDrawer
        item={selectedItem}
        projectKey={project.key}
        sprintName={sprintQuery.data?.find((sprint) => sprint.id === selectedItem?.sprintId)?.name}
        onOpenChange={(open) => { if (!open) closeItem(); }}
        onOpenSubtask={(workItemId) => { void api.getWorkItemDetails(workItemId).then((details) => { const child = details as unknown as BacklogItem; setItems((current) => current.some((item) => item.id === child.id) ? current : [...current, child]); openItem(child); }); }}
      />
    </Page>
  );
}
