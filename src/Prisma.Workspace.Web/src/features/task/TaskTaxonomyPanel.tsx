import { useEffect, useState, useCallback } from 'react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import { ControlScope, Field, MoreFields, fieldErrorText, fieldLabel } from '../../components/DetailBlock';
import { api } from '../../services/api';
import { useOrganizationAccess } from '../access/useAccess';

interface Catalog { id: string; name: string; color: string; }

interface Props {
  workItemId: string;
  taskTypeId?: string | null;
  points?: number | null;
  tagIds: string[];
  showPoints?: boolean;
  onChanged: () => void;
}

const Columns = styled(ControlScope)`display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 16px;align-items:start;@media(max-width:760px){grid-template-columns:minmax(0,1fr);}`;
const Group = styled.div`display:grid;gap:6px;min-width:0;`;
const Label = styled.span`${fieldLabel}`;
const Tags = styled.div`display:flex;min-height:44px;flex-wrap:wrap;align-items:center;gap:6px;`;
const ErrorText = styled.p`${fieldErrorText}margin-top:12px;`;
const Muted = styled.span`color:${({ theme }) => theme.color.textMutedAccessible};font-size:13.5px;`;
const AddRow = styled.div`display:flex;gap:8px;>input{flex:1;}`;
const Add = styled.button`
  flex:0 0 auto;min-height:44px;padding:0 14px;border:1px solid ${({ theme }) => theme.color.borderStrong};border-radius:${({ theme }) => theme.radius.md};
  background:${({ theme }) => theme.color.surface};color:${({ theme }) => theme.color.brandAccessible};font-size:13px;font-weight:600;
  &:hover{border-color:${({ theme }) => theme.color.brandAccessible};}
`;

export const TaskTaxonomyPanel: React.FC<Props> = ({ workItemId, taskTypeId, points, tagIds, showPoints = true, onChanged }) => {
  const { canCreate } = useOrganizationAccess();
  const [types, setTypes] = useState<Catalog[]>([]);
  const [tags, setTags] = useState<Catalog[]>([]);
  const [newType, setNewType] = useState('');
  const [newTag, setNewTag] = useState('');
  const [error, setError] = useState('');

  const loadCatalogs = useCallback(async () => {
    try {
      const [t, g] = await Promise.all([api.getTaskTypes(), api.getTags()]);
      setTypes(t); setTags(g);
    } catch { /* silencioso */ }
  }, []);

  useEffect(() => { loadCatalogs(); }, [loadCatalogs]);

  const guard = async (action: () => Promise<void>) => {
    setError('');
    try { await action(); } catch (failure) { setError((failure as Error).message); }
  };

  const save = (typeId: string | null, pts: number | null, tIds: string[]) => guard(async () => {
    await api.setTaxonomy(workItemId, typeId, pts, tIds);
    onChanged();
  });

  const toggleTag = async (id: string) => {
    const next = tagIds.includes(id) ? tagIds.filter(x => x !== id) : [...tagIds, id];
    await save(taskTypeId ?? null, points ?? null, next);
  };

  const createType = () => guard(async () => {
    if (!newType.trim()) return;
    const created = await api.createTaskType(newType.trim(), '#1E7BD7');
    setNewType('');
    await loadCatalogs();
    await api.setTaxonomy(workItemId, created.id, points ?? null, tagIds);
    onChanged();
  });

  const createTag = () => guard(async () => {
    if (!newTag.trim()) return;
    const palette = ['#EF4444', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899'];
    const color = palette[Math.floor(Math.random() * palette.length)];
    const created = await api.createTag(newTag.trim(), color);
    setNewTag('');
    await loadCatalogs();
    await api.setTaxonomy(workItemId, taskTypeId ?? null, points ?? null, [...tagIds, created.id]);
    onChanged();
  });

  return (
    <>
    <Columns>
      <Group>
          <Label>Tipo de tarefa</Label>
          <select
            aria-label="Tipo de tarefa"
            value={taskTypeId ?? ''}
            onChange={e => save(e.target.value || null, points ?? null, tagIds)}
          >
            <option value="">Sem tipo</option>
            {types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
      </Group>

      <Group>
          <Label>Tags</Label>
          <Tags>
            {tags.map(t => {
              const on = tagIds.includes(t.id);
              return (
                <ActionButton
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  loadingLabel={on ? `Removendo a tag ${t.name}` : `Aplicando a tag ${t.name}`}
                  onClick={() => toggleTag(t.id)}
                  style={{
                    fontSize: 13, fontWeight: 600, padding: '4px 11px', borderRadius: 999,
                    border: `1px solid ${t.color}`,
                    color: on ? '#fff' : 'inherit', background: on ? t.color : 'transparent'
                  }}
                >
                  {t.name}
                </ActionButton>
              );
            })}
            {tags.length === 0 && <Muted>Nenhuma tag ainda.</Muted>}
          </Tags>
      </Group>

      {showPoints && <Field>Pontos
        <input
          type="number"
          min="0"
          defaultValue={points ?? ''}
          placeholder="—"
          onBlur={e => {
            const v = e.target.value ? Number(e.target.value) : null;
            if (v !== (points ?? null)) save(taskTypeId ?? null, v, tagIds);
          }}
        />
      </Field>}
    </Columns>
    {canCreate && <MoreFields storageKey="prisma-task-more-taxonomy" label="Criar tipo ou tag" itemId={workItemId}>
      <Columns>
        <AddRow>
          <input placeholder="Novo tipo..." value={newType} onChange={e => setNewType(e.target.value)} />
          <Add as={ActionButton} type="button" loadingLabel="Criando tipo" onClick={createType}>+ Criar</Add>
        </AddRow>
        <AddRow>
          <input placeholder="Nova tag..." value={newTag} onChange={e => setNewTag(e.target.value)} />
          <Add as={ActionButton} type="button" loadingLabel="Criando tag" onClick={createTag}>+ Criar</Add>
        </AddRow>
      </Columns>
    </MoreFields>}
    {error && <ErrorText role="alert">{error}</ErrorText>}
    </>
  );
};
