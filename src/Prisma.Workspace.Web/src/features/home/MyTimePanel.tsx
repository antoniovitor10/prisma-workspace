import { useQuery } from '@tanstack/react-query';
import { CalendarRange, Clock3, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import { api } from '../../services/api';
import { useOrganization } from '../organizations/OrganizationState';
import { DayAdjustDialog } from '../time/DayAdjustDialog';
import { MyTimeDialog } from '../time/MyTimeDialog';
import { DAILY_GOAL_SECONDS, formatClock, formatDayLabel, formatHm, todayInBrazil, weekTotalSeconds, type WeeklyTime } from '../time/myTime';
import { useActiveTimer } from '../time/useActiveTimer';
import { Panel, PanelAction, PanelHeader, PanelMessage, PanelTools } from './HomePanel.styles';

const Body = styled.div`
  display:grid;grid-template-columns:repeat(2,minmax(110px,150px)) minmax(0,1fr);gap:16px;padding:16px;
  @media(max-width:760px){grid-template-columns:1fr 1fr;gap:14px;}
`;
const Figure = styled.div`
  min-width:0;
  span,small{display:block;color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};}
  span{font-weight:700;}
  strong{display:block;margin:3px 0;color:${({ theme }) => theme.color.text};font-size:${({ theme }) => theme.fontSize.xl};letter-spacing:-.03em;font-variant-numeric:tabular-nums;}
`;
const Progress = styled.div`
  height:6px;margin-top:7px;overflow:hidden;border-radius:${({ theme }) => theme.radius.pill};background:${({ theme }) => theme.color.neutral[200]};
  >div{height:100%;border-radius:inherit;background:${({ theme }) => theme.color.brandControlBackground};}
`;
const Timer = styled.div`
  display:flex;min-width:0;min-height:56px;align-items:center;gap:12px;align-self:center;padding:8px 12px;border:1px solid ${({ theme }) => theme.color.border};
  border-radius:${({ theme }) => theme.radius.md};background:${({ theme }) => theme.color.surfaceSubtle};color:${({ theme }) => theme.color.textMutedAccessible};font-size:13px;
  >div{min-width:0;flex:1;}
  strong{display:block;overflow:hidden;color:${({ theme }) => theme.color.text};text-overflow:ellipsis;white-space:nowrap;}
  time{color:${({ theme }) => theme.color.brandAccessible};font-weight:700;font-variant-numeric:tabular-nums;}
  @media(max-width:760px){grid-column:1/-1;}
`;
const Days = styled.ul`
  display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;margin:0;padding:0 16px 16px;list-style:none;
  @media(max-width:760px){display:flex;overflow-x:auto;li{flex:0 0 84px;}}
`;
const Day = styled.button`
  display:grid;width:100%;min-height:56px;justify-items:center;align-content:center;gap:3px;padding:6px 4px;border:1px solid ${({ theme }) => theme.color.border};
  border-radius:${({ theme }) => theme.radius.md};background:${({ theme }) => theme.color.surface};color:${({ theme }) => theme.color.text};
  span{color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};white-space:nowrap;}
  strong{font-size:${({ theme }) => theme.fontSize.sm};font-variant-numeric:tabular-nums;}
  &[aria-current='date']{border-color:${({ theme }) => theme.color.brand};background:color-mix(in srgb, ${({ theme }) => theme.color.brand} 8%, ${({ theme }) => theme.color.surface});}
  &:hover{border-color:${({ theme }) => theme.color.brand};}
`;

/** Horas de hoje e da semana, meta e cronômetro, sem clique, com ajuste por dia. */
export function MyTimePanel() {
  const { current } = useOrganization();
  const { timer, elapsed, stopTimer } = useActiveTimer();
  const [weekOpen, setWeekOpen] = useState(false);
  const [adjustDay, setAdjustDay] = useState<string | null>(null);
  const weekQuery = useQuery<WeeklyTime>({
    queryKey: ['my-weekly-time', current.id],
    queryFn: () => api.getMyWeeklyTime(),
  });
  const { refetch } = weekQuery;

  // Horas também mudam no quadro, no detalhe da tarefa, no topo e em outra aba.
  useEffect(() => {
    const sync = () => { void refetch(); };
    window.addEventListener('timer-change', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('timer-change', sync);
      window.removeEventListener('focus', sync);
    };
  }, [refetch]);

  // A resposta já inclui o cronômetro até o momento da leitura; daí em diante a tela conta.
  const startedAt = timer ? new Date(timer.startedAt).getTime() : 0;
  const sinceRead = timer
    ? Math.max(0, Math.floor((startedAt + elapsed * 1000 - Math.max(startedAt, weekQuery.dataUpdatedAt)) / 1000))
    : 0;
  const today = todayInBrazil();
  const todaySeconds = (weekQuery.data?.days.find(day => day.date === today)?.totalSeconds ?? 0) + sinceRead;
  const weekSeconds = weekTotalSeconds(weekQuery.data) + sinceRead;
  const percent = Math.round((todaySeconds / DAILY_GOAL_SECONDS) * 100);
  const goal = formatHm(DAILY_GOAL_SECONDS);

  return (
    <Panel aria-labelledby="home-my-time">
      <PanelHeader>
        <Clock3 size={16} />
        <div className="title"><h2 id="home-my-time">Meu Tempo</h2><p>Suas horas de hoje e da semana. Escolha um dia para ajustar.</p></div>
        <PanelTools>
          <PanelAction type="button" onClick={() => setWeekOpen(true)}><CalendarRange size={14} />Ver semana</PanelAction>
        </PanelTools>
      </PanelHeader>

      {weekQuery.isError && !weekQuery.data ? (
        <PanelMessage role="alert">
          Não foi possível carregar suas horas.
          <PanelAction as={ActionButton} type="button" loadingLabel="Carregando suas horas" onClick={() => refetch()}>Tentar novamente</PanelAction>
        </PanelMessage>
      ) : !weekQuery.data ? <PanelMessage role="status">Carregando suas horas...</PanelMessage> : (
        <>
          <Body>
            <Figure>
              <span>Hoje</span>
              <strong>{formatHm(todaySeconds)}</strong>
              <small>de {goal} ({percent}%)</small>
              <Progress
                role="progressbar"
                aria-label="Horas de hoje em relação à meta"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, percent)}
                aria-valuetext={`${formatHm(todaySeconds)} de ${goal}`}
              ><div style={{ width: `${Math.min(100, percent)}%` }} /></Progress>
            </Figure>
            <Figure>
              <span>Semana</span>
              <strong>{formatHm(weekSeconds)}</strong>
              <small>Meta diária: {goal}</small>
            </Figure>
            <Timer role="group" aria-label="Cronômetro">
              {timer ? (
                <>
                  <div><strong>{timer.workItemTitle ?? 'Tarefa'}</strong><time>{formatClock(elapsed)}</time></div>
                  <PanelAction
                    as={ActionButton}
                    type="button"
                    loading={stopTimer.isPending}
                    loadingLabel="Parando cronômetro"
                    onClick={() => stopTimer.mutate(timer.workItemId)}
                  ><Square size={12} />Parar cronômetro</PanelAction>
                </>
              ) : <div>Nenhum cronômetro em andamento.</div>}
            </Timer>
          </Body>
          <Days aria-label="Horas por dia da semana">
            {weekQuery.data.days.map(day => {
              const seconds = day.date === today ? todaySeconds : day.totalSeconds;
              return (
                <li key={day.date}>
                  <Day
                    type="button"
                    aria-current={day.date === today ? 'date' : undefined}
                    aria-label={`Ajustar ${formatDayLabel(day.date)}: ${formatHm(seconds)}`}
                    onClick={() => setAdjustDay(day.date)}
                  ><span>{formatDayLabel(day.date)}</span><strong>{formatHm(seconds)}</strong></Day>
                </li>
              );
            })}
          </Days>
        </>
      )}

      <MyTimeDialog open={weekOpen} onClose={() => setWeekOpen(false)} onChanged={() => refetch()} />
      <DayAdjustDialog day={adjustDay} onClose={() => setAdjustDay(null)} onChanged={() => refetch()} />
    </Panel>
  );
}
