import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import {
  CancelButton, DetailText, Input, Modal, ModalActions, ModalForm, ModalOverlay, ModalTitle, Select, SubmitButton,
} from '../../pages/Kanban.styles';
import { api } from '../../services/api';
import { TimeEntryRow, type TimeEntryRowData } from '../task/TimeEntryRow';
import { formatDayLabel, formatHm, suggestStart } from './myTime';

interface DayTask { workItemId: string; title: string; seconds: number; entries?: TimeEntryRowData[] }
interface Justification { id: string; reason: string; hours: number }

const Tabs = styled.div`display:flex;gap:6px;border-bottom:1px solid ${({ theme }) => theme.color.border};`;
const Tab = styled.button`
  margin-bottom:-1px;padding:8px 14px;border-bottom:2px solid transparent;
  color:${({ theme }) => theme.color.textMutedAccessible};font-size:15px;font-weight:700;
  &[aria-pressed='true']{color:${({ theme }) => theme.color.brandAccessible};border-bottom-color:${({ theme }) => theme.color.brandAccessible};}
`;
const Line = styled.div`
  display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 0;color:${({ theme }) => theme.color.text};font-size:15px;
  >span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  >span:last-child{display:inline-flex;align-items:center;gap:10px;}
`;
const RemoveButton = styled.button`color:${({ theme }) => theme.color.textMutedAccessible};`;
const Field = styled.label`
  display:grid;gap:5px;color:${({ theme }) => theme.color.textMutedAccessible};font-size:13px;font-weight:700;
`;
const ErrorText = styled.p`color:${({ theme }) => theme.color.danger};font-size:13px;`;

interface Props {
  /** Dia em ajuste (AAAA-MM-DD); nulo mantém o diálogo fechado. */
  day: string | null;
  onClose: () => void;
  /** Chamado depois de somar, alterar ou excluir horas do dia. */
  onChanged?: () => unknown;
}

/** Ajuste de um dia de Meu Tempo: horas por tarefa, soma manual e justificativa. */
export function DayAdjustDialog({ day, onClose, onChanged }: Props) {
  return (
    <Dialog.Root open={day !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay asChild>
          <ModalOverlay>
            <Dialog.Content asChild aria-describedby={undefined}>
              <Modal>{day && <DayAdjustContent key={day} day={day} onClose={onClose} onChanged={onChanged} />}</Modal>
            </Dialog.Content>
          </ModalOverlay>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DayAdjustContent({ day, onClose, onChanged }: Props & { day: string }) {
  const [tab, setTab] = useState<'tarefas' | 'justificar'>('tarefas');
  const [dayTasks, setDayTasks] = useState<DayTask[]>([]);
  const [justifications, setJustifications] = useState<Justification[]>([]);
  const [tasks, setTasks] = useState<{ id: string; title: string; boardName: string }[]>([]);
  const [taskId, setTaskId] = useState('');
  const [minutes, setMinutes] = useState<number | undefined>(undefined);
  const [chosenStart, setChosenStart] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState<number | undefined>(undefined);
  const [pending, setPending] = useState<'adjust' | 'justification' | null>(null);
  const [error, setError] = useState('');

  const loadDay = useCallback(async () => {
    try {
      const [daily, justified] = await Promise.all([api.getDailyByTask(day), api.getJustifications(day)]);
      setDayTasks(daily);
      setJustifications(justified);
    } catch { /* os formulários continuam disponíveis */ }
  }, [day]);

  useEffect(() => { void loadDay(); }, [loadDay]);

  useEffect(() => {
    let active = true;
    const loadTasks = async () => {
      try {
        const boards = await api.getBoards() as { id: string; name: string }[];
        const lists = await Promise.all(boards.map(async board =>
          (await api.getWorkItems(board.id) as { id: string; title: string }[])
            .map(item => ({ id: item.id, title: item.title, boardName: board.name }))));
        if (active) setTasks(lists.flat());
      } catch (e) { console.error(e); }
    };
    void loadTasks();
    return () => { active = false; };
  }, []);

  const start = chosenStart ?? suggestStart(day, minutes ?? 1, dayTasks.flatMap(task => task.entries ?? []));
  const selectTab = (next: typeof tab) => { setError(''); setTab(next); };
  const refresh = async () => { await Promise.all([loadDay(), onChanged?.()]); };

  const submitAdjust = async (event: FormEvent) => {
    event.preventDefault();
    if (!taskId || !minutes || !start) return;
    setPending('adjust');
    setError('');
    try {
      const startedAt = new Date(`${day}T${start}:00-03:00`);
      await api.createManualTimeEntry({
        workItemId: taskId,
        startedAt: startedAt.toISOString(),
        endedAt: new Date(startedAt.getTime() + minutes * 60000).toISOString(),
        note: 'Ajuste manual',
      });
      await onChanged?.();
      onClose();
    } catch (e) {
      setError((e as Error).message || 'Erro ao ajustar o tempo.');
    } finally { setPending(null); }
  };

  const submitJustification = async (event: FormEvent) => {
    event.preventDefault();
    if (!reason.trim() || !hours) return;
    setPending('justification');
    setError('');
    try {
      await api.addJustification(day, reason.trim(), hours);
      setReason('');
      setHours(undefined);
      await loadDay();
    } catch (e) {
      setError((e as Error).message || 'Erro ao justificar o dia.');
    } finally { setPending(null); }
  };

  const removeJustification = async (id: string) => {
    await api.deleteJustification(id);
    await loadDay();
  };

  return (
    <>
      <Dialog.Title asChild><ModalTitle>Ajustar: {formatDayLabel(day)}</ModalTitle></Dialog.Title>
      <Tabs role="group" aria-label="Tipo de ajuste">
        <Tab type="button" aria-pressed={tab === 'tarefas'} onClick={() => selectTab('tarefas')}>Ajustar tarefas</Tab>
        <Tab type="button" aria-pressed={tab === 'justificar'} onClick={() => selectTab('justificar')}>Justificar o dia</Tab>
      </Tabs>

      {tab === 'tarefas' && (
        <>
          {dayTasks.length > 0 && (
            <div>
              <DetailText style={{ fontWeight: 700, marginBottom: 6 }}>Horas neste dia por tarefa</DetailText>
              {dayTasks.map(task => (
                <div key={task.workItemId}>
                  <Line><span>{task.title}</span><strong>{formatHm(task.seconds)}</strong></Line>
                  {task.entries?.map(entry => <TimeEntryRow key={entry.id} entry={entry} own onChanged={refresh} />)}
                </div>
              ))}
            </div>
          )}
          <DetailText>
            Para diminuir ou corrigir, use Alterar ou Excluir no apontamento. Para somar, adicione tempo a uma tarefa neste dia.
          </DetailText>
          {tasks.length === 0 ? (
            <>
              <DetailText>Nenhuma tarefa encontrada.</DetailText>
              <ModalActions><CancelButton type="button" onClick={onClose}>Fechar</CancelButton></ModalActions>
            </>
          ) : (
            <ModalForm onSubmit={submitAdjust}>
              <Select aria-label="Tarefa" value={taskId} onChange={e => setTaskId(e.target.value)}>
                <option value="">Selecionar tarefa</option>
                {tasks.map(task => <option key={task.id} value={task.id}>{task.boardName} — {task.title}</option>)}
              </Select>
              <Input
                type="number"
                min="1"
                aria-label="Minutos a adicionar"
                placeholder="Minutos a adicionar"
                value={minutes || ''}
                onChange={e => setMinutes(e.target.value ? Number(e.target.value) : undefined)}
              />
              <Field>
                Início (horário de Brasília)
                <Input
                  type="time"
                  required
                  value={start}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'day-adjust-error' : undefined}
                  onChange={e => setChosenStart(e.target.value)}
                />
              </Field>
              {error && <ErrorText id="day-adjust-error" role="alert">{error}</ErrorText>}
              <ModalActions>
                <CancelButton type="button" onClick={onClose}>Fechar</CancelButton>
                <SubmitButton as={ActionButton} type="submit" disabled={!taskId || !minutes} loading={pending === 'adjust'} loadingLabel="Adicionando tempo">Adicionar</SubmitButton>
              </ModalActions>
            </ModalForm>
          )}
        </>
      )}

      {tab === 'justificar' && (
        <>
          <DetailText>Justifique o dia (férias, atestado, feriado). Abate da meta de 8h.</DetailText>
          {justifications.length > 0 && (
            <div>
              {justifications.map(item => (
                <Line key={item.id}>
                  <span>{item.reason}</span>
                  <span>
                    <strong>{item.hours}h</strong>
                    <RemoveButton as={ActionButton} type="button" aria-label={`Remover justificativa ${item.reason}`} loadingLabel="Removendo justificativa" onClick={() => removeJustification(item.id)}><X size={14} /></RemoveButton>
                  </span>
                </Line>
              ))}
            </div>
          )}
          <ModalForm onSubmit={submitJustification}>
            <Select aria-label="Motivo" value={reason} onChange={e => setReason(e.target.value)}>
              <option value="">Motivo</option>
              <option value="Férias">Férias</option>
              <option value="Atestado">Atestado</option>
              <option value="Feriado">Feriado</option>
              <option value="Folga">Folga</option>
              <option value="Outro">Outro</option>
            </Select>
            <Input
              type="number"
              min="1"
              max="24"
              aria-label="Horas"
              placeholder="Horas"
              value={hours || ''}
              onChange={e => setHours(e.target.value ? Number(e.target.value) : undefined)}
            />
            {error && <ErrorText role="alert">{error}</ErrorText>}
            <ModalActions>
              <CancelButton type="button" onClick={onClose}>Fechar</CancelButton>
              <SubmitButton as={ActionButton} type="submit" disabled={!reason || !hours} loading={pending === 'justification'} loadingLabel="Justificando o dia">Justificar</SubmitButton>
            </ModalActions>
          </ModalForm>
        </>
      )}
    </>
  );
}
