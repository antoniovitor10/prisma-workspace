import { useEffect, useState, useCallback } from 'react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import { ControlScope, fieldErrorText, fieldLabel } from '../../components/DetailBlock';
import { api } from '../../services/api';

interface ChecklistItem { id: string; text: string; done: boolean; position: number; }

interface Props {
  workItemId: string;
  onChanged?: () => void;
}

const Label = styled.span`${fieldLabel}`;
const ErrorText = styled.p`${fieldErrorText}margin-top:10px;`;
const Muted = styled.span`color:${({ theme }) => theme.color.textMutedAccessible};font-size:13.5px;`;
const Text = styled.span<{ $done: boolean }>`flex:1;color:${({ theme, $done }) => $done ? theme.color.textMutedAccessible : theme.color.text};font-size:14.5px;text-decoration:${({ $done }) => $done ? 'line-through' : 'none'};`;
const Remove = styled.button`min-width:28px;min-height:28px;color:${({ theme }) => theme.color.textMutedAccessible};font-size:16px;line-height:1;`;
const Add = styled.button`
  flex:0 0 auto;min-height:44px;padding:0 14px;border-radius:${({ theme }) => theme.radius.md};
  background:${({ theme }) => theme.color.brandControlBackground};color:${({ theme }) => theme.color.onBrand};font-size:13px;font-weight:600;
`;

export const TaskChecklistPanel: React.FC<Props> = ({ workItemId, onChanged }) => {
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const guard = async (action: () => Promise<void>) => {
    setError('');
    try { await action(); } catch (failure) { setError((failure as Error).message); }
  };

  const load = useCallback(async () => {
    try { setItems(await api.getChecklist(workItemId)); } catch { /* silencioso */ }
  }, [workItemId]);

  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || adding) return;
    setAdding(true);
    await guard(async () => {
      await api.addChecklistItem(workItemId, text.trim());
      setText('');
      await load();
      onChanged?.();
    });
    setAdding(false);
  };

  const toggle = (item: ChecklistItem) => guard(async () => {
    await api.toggleChecklistItem(workItemId, item.id, !item.done);
    await load();
    onChanged?.();
  });

  const remove = (item: ChecklistItem) => guard(async () => {
    await api.deleteChecklistItem(workItemId, item.id);
    await load();
    onChanged?.();
  });

  const done = items.filter(i => i.done).length;

  return (
    <ControlScope style={{ marginBottom: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <Label>Checklist</Label>
        {items.length > 0 && <Label>{done}/{items.length}</Label>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map(item => (
          <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={item.done} onChange={() => toggle(item)} />
            <Text $done={item.done}>{item.text}</Text>
            <Remove as={ActionButton} type="button" loadingLabel="Removendo item do checklist" onClick={() => remove(item)}>×</Remove>
          </div>
        ))}
        {items.length === 0 && <Muted>Nenhum item ainda.</Muted>}
      </div>
      <form onSubmit={add} style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        <input style={{ flex: 1 }} placeholder="Novo item..." value={text} onChange={e => setText(e.target.value)} />
        <Add as={ActionButton} type="submit" loading={adding} loadingLabel="Adicionando item ao checklist">+ Adicionar</Add>
      </form>
      {error && <ErrorText role="alert">{error}</ErrorText>}
    </ControlScope>
  );
};
