import * as Dialog from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import { CancelButton, DetailText, Modal, ModalActions, ModalOverlay, ModalTitle, SmallButton } from '../../pages/Kanban.styles';
import { api } from '../../services/api';
import { DayAdjustDialog } from './DayAdjustDialog';
import {
  TempoAdjust, TempoBarFill, TempoBarTrack, TempoDay, TempoDayLabel, TempoEmptyHours, TempoGrid, TempoOverBadge, TempoPct, TempoTodayBadge,
} from './MyTime.styles';
import { DAILY_GOAL_SECONDS, formatDayLabel, formatHm, formatWeekLabel, todayInBrazil, weekTotalSeconds, type WeeklyTime } from './myTime';

const WeekNav = styled.div`display:flex;align-items:center;justify-content:center;gap:12px;`;
const ErrorText = styled.p`color:${({ theme }) => theme.color.danger};font-size:13px;text-align:center;`;

interface Props {
  open: boolean;
  onClose: () => void;
  /** Chamado depois que as horas de um dia mudam. */
  onChanged?: () => unknown;
}

/** "Meu Tempo": horas da semana com navegação entre semanas e ajuste por dia. */
export function MyTimeDialog({ open, onClose, onChanged }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay asChild>
          <ModalOverlay>
            <Dialog.Content asChild aria-describedby={undefined}>
              <Modal wide><MyTimeContent onClose={onClose} onChanged={onChanged} /></Modal>
            </Dialog.Content>
          </ModalOverlay>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function MyTimeContent({ onClose, onChanged }: Omit<Props, 'open'>) {
  const [week, setWeek] = useState<WeeklyTime | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adjustDay, setAdjustDay] = useState<string | null>(null);

  const loadWeek = useCallback(async (weekStart?: string) => {
    setLoading(true);
    setError('');
    try {
      setWeek(await api.getMyWeeklyTime(weekStart) as WeeklyTime);
    } catch {
      setError('Erro ao carregar seu tempo semanal.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadWeek(); }, [loadWeek]);

  const shiftWeek = (days: number) => {
    if (!week) return;
    const date = new Date(`${week.weekStart}T12:00:00`);
    date.setDate(date.getDate() + days);
    return loadWeek(date.toISOString().slice(0, 10));
  };

  const refresh = async () => { await Promise.all([loadWeek(week?.weekStart), onChanged?.()]); };
  const today = todayInBrazil();

  return (
    <>
      <Dialog.Title asChild><ModalTitle>Meu Tempo</ModalTitle></Dialog.Title>
      <WeekNav>
        <SmallButton as={ActionButton} type="button" loadingLabel="Carregando semana anterior" onClick={() => shiftWeek(-7)}>
          <ChevronLeft size={14} />
          <span>Anterior</span>
        </SmallButton>
        <strong>{week ? formatWeekLabel(week.weekStart) : '—'}</strong>
        <SmallButton as={ActionButton} type="button" loadingLabel="Carregando próxima semana" onClick={() => shiftWeek(7)}>
          <span>Próxima</span>
          <ChevronRight size={14} />
        </SmallButton>
      </WeekNav>

      {error && <ErrorText role="alert">{error}</ErrorText>}
      {loading ? <DetailText>Carregando...</DetailText> : week && (
        <>
          <TempoGrid>
            {week.days.map(day => {
              const percent = (day.totalSeconds / DAILY_GOAL_SECONDS) * 100;
              const rounded = Math.round(percent);
              const height = day.totalSeconds > 0 ? Math.min(100, Math.max(14, percent)) : 0;
              const isToday = day.date === today;
              const over = day.totalSeconds - DAILY_GOAL_SECONDS;
              return (
                <TempoDay key={day.date}>
                  <TempoBarTrack>
                    {isToday && <TempoTodayBadge>HOJE</TempoTodayBadge>}
                    {over > 0 && <TempoOverBadge>+{formatHm(over)}</TempoOverBadge>}
                    {day.totalSeconds > 0 ? (
                      <TempoBarFill $pct={height} $today={isToday}><span>{formatHm(day.totalSeconds)}</span></TempoBarFill>
                    ) : <TempoEmptyHours>0h00</TempoEmptyHours>}
                  </TempoBarTrack>
                  <TempoPct $over={rounded >= 100}>{rounded}%</TempoPct>
                  <TempoAdjust type="button" onClick={() => setAdjustDay(day.date)}>Ajustar</TempoAdjust>
                  <TempoDayLabel>{formatDayLabel(day.date)}</TempoDayLabel>
                </TempoDay>
              );
            })}
          </TempoGrid>
          <DetailText style={{ textAlign: 'center' }}>
            Meta diária: {DAILY_GOAL_SECONDS / 3600}h. Total da semana: <strong>{formatHm(weekTotalSeconds(week))}</strong>
          </DetailText>
        </>
      )}

      <ModalActions>
        <CancelButton type="button" onClick={onClose}>Fechar</CancelButton>
      </ModalActions>
      <DayAdjustDialog day={adjustDay} onClose={() => setAdjustDay(null)} onChanged={refresh} />
    </>
  );
}
