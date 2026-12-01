import { useState, type FormEvent } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import { api } from '../../services/api';

export interface TimeEntryRowData {
  id: string;
  startedAt: string;
  endedAt?: string | null;
  note?: string | null;
  durationSeconds?: number | null;
}

interface Props {
  entry: TimeEntryRowData;
  /** Nome de quem lançou, quando a lista mistura pessoas. */
  author?: string;
  /** O lançamento é da pessoa logada: só o dono altera ou exclui. */
  own: boolean;
  onChanged: () => Promise<unknown> | void;
}

const Root = styled.article`
  display:grid;gap:8px;padding:10px 16px;border-bottom:1px solid ${({theme})=>theme.color.border};
  strong{font-size:13px;color:${({theme})=>theme.color.text};}
  p,small{margin:2px 0 0;color:${({theme})=>theme.color.textMuted};font-size:12px;}
`;
const Line = styled.div`display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;`;
const Actions = styled.div`display:flex;flex-wrap:wrap;align-items:center;gap:6px;`;
const Action = styled.button<{ $danger?: boolean; $primary?: boolean }>`
  display:inline-flex;align-items:center;gap:5px;min-height:30px;padding:0 9px;cursor:pointer;
  border:1px solid ${({theme,$danger,$primary})=>$danger?theme.color.danger:$primary?theme.color.brand:theme.color.border};
  border-radius:${({theme})=>theme.radius.md};
  background:${({theme,$primary})=>$primary?theme.color.brand:theme.color.surface};
  color:${({theme,$danger,$primary})=>$danger?theme.color.danger:$primary?'white':theme.color.text};
  font-size:12.5px;font-weight:700;&:disabled{opacity:.5;}
`;
const Form = styled.form`
  display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;
  label{display:grid;gap:4px;font-size:12.5px;font-weight:700;color:${({theme})=>theme.color.textMuted};}
  input{min-width:0;min-height:32px;padding:0 8px;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.surface};color:${({theme})=>theme.color.text};font-size:13px;}
  >div{grid-column:1/-1;justify-content:flex-end;}
`;
const ErrorText = styled.p`&&{color:${({theme})=>theme.color.danger};}`;

/** Uma linha de apontamento, com alterar e excluir para o dono. */
export function TimeEntryRow({ entry, author, own, onChanged }: Props) {
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const period = `${formatDateTime(entry.startedAt)} — ${entry.endedAt ? formatDateTime(entry.endedAt) : 'em andamento'}`;
  const editable = own && Boolean(entry.endedAt);
  const errorId = `time-entry-error-${entry.id}`;
  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};

  const open = (next: 'edit' | 'delete') => {
    setError('');
    setStart(localInput(entry.startedAt));
    setEnd(localInput(entry.endedAt!));
    setMode(next);
  };
  const run = async (write: () => Promise<unknown>) => {
    setError('');
    setSaving(true);
    try {
      await write();
      setMode('view');
      await onChanged();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const startedAt = toInstant(start, entry.startedAt);
    const endedAt = toInstant(end, entry.endedAt!);
    if (new Date(endedAt) <= new Date(startedAt)) {
      setError('O fim deve ser maior que o início.');
      return;
    }
    void run(() => api.updateTimeEntry(entry.id, { startedAt, endedAt, note: entry.note ?? undefined }));
  };

  return <Root>
    <Line>
      <div>{author && <strong>{author}</strong>}<p>{period}</p>{entry.note && <small>{entry.note}</small>}</div>
      <Actions>
        <strong>{formatSeconds(entry.durationSeconds ?? 0)}</strong>
        {editable && mode === 'view' && <>
          <Action type="button" aria-label={`Alterar apontamento de ${period}`} onClick={() => open('edit')}><Pencil size={12} />Alterar</Action>
          <Action type="button" aria-label={`Excluir apontamento de ${period}`} onClick={() => open('delete')}><Trash2 size={12} />Excluir</Action>
        </>}
      </Actions>
    </Line>
    {mode === 'edit' && <Form onSubmit={save}>
      <label>Novo início<input type="datetime-local" required value={start} {...invalid} onChange={event => setStart(event.target.value)} /></label>
      <label>Novo fim<input type="datetime-local" required value={end} {...invalid} onChange={event => setEnd(event.target.value)} /></label>
      <Actions>
        <Action type="button" disabled={saving} onClick={() => setMode('view')}>Cancelar</Action>
        <Action as={ActionButton} $primary type="submit" loading={saving} loadingLabel="Salvando apontamento">Salvar apontamento</Action>
      </Actions>
    </Form>}
    {mode === 'delete' && <Line>
      <p>Excluir este apontamento? O tempo sai do total da tarefa.</p>
      <Actions>
        <Action type="button" disabled={saving} onClick={() => setMode('view')}>Cancelar</Action>
        <Action as={ActionButton} $danger type="button" loading={saving} loadingLabel="Excluindo apontamento"
          onClick={() => run(() => api.deleteTimeEntry(entry.id))}>Confirmar exclusão</Action>
      </Actions>
    </Line>}
    {error && <ErrorText id={errorId} role="alert">{error}</ErrorText>}
  </Root>;
}

function localInput(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
/** O campo só vai até o minuto: sem mudança, mantém os segundos que o cronômetro gravou. */
function toInstant(input: string, original: string) {
  return input === localInput(original) ? original : new Date(input).toISOString();
}
function formatSeconds(seconds: number) {
  return `${Math.floor(seconds / 3600)}h ${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}min`;
}
function formatDateTime(value: string) { return new Date(value).toLocaleString('pt-BR'); }
