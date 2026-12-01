import { useQuery } from '@tanstack/react-query';
import { CalendarRange, ChevronDown, Clock3, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';
import { api } from '../../services/api';
import { useOrganization } from '../organizations/OrganizationState';
import { DayAdjustDialog } from '../time/DayAdjustDialog';
import { MyTimeDialog } from '../time/MyTimeDialog';
import { DAILY_GOAL_SECONDS, formatClock, formatDayLabel, formatHm, todayInBrazil, weekTotalSeconds, type WeeklyTime } from '../time/myTime';
import { useActiveTimer } from '../time/useActiveTimer';
import { Panel, PanelAction, PanelMessage } from './HomePanel.styles';
import { setTimeDaysOpen, useHomePreferences } from './homePreferences';

/* Uma linha no computador; no celular, título e botões, horas e, se houver, o cronômetro. */
const Strip = styled.div`
  display:flex;flex-wrap:wrap;align-items:center;gap:4px 20px;min-height:56px;padding:6px 8px 6px 16px;
  @media(max-width:760px){gap:8px 14px;padding:8px 8px 10px 14px;}
`;
const Title = styled.div`
  display:flex;flex:0 0 auto;align-items:center;gap:9px;color:${({ theme }) => theme.color.textMutedAccessible};
  h2{color:${({ theme }) => theme.color.text};font-size:14px;letter-spacing:-.01em;}
`;
const Figure = styled.div`
  display:flex;flex:0 0 auto;align-items:center;gap:6px;color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};white-space:nowrap;font-variant-numeric:tabular-nums;
  strong{color:${({ theme }) => theme.color.text};font-size:${({ theme }) => theme.fontSize.sm};}
  @media(max-width:760px){order:1;}
`;
const Progress = styled.div`
  width:96px;height:4px;overflow:hidden;border-radius:${({ theme }) => theme.radius.pill};background:${({ theme }) => theme.color.neutral[200]};
  >div{height:100%;border-radius:inherit;background:${({ theme }) => theme.color.brandControlBackground};}
  @media(max-width:760px){width:56px;}
`;
const Timer = styled.div`
  display:flex;min-width:0;flex:1 1 180px;align-items:center;gap:10px;color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};
  strong{min-width:0;overflow:hidden;color:${({ theme }) => theme.color.text};font-size:13px;text-overflow:ellipsis;white-space:nowrap;}
  time{color:${({ theme }) => theme.color.brandAccessible};font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;}
  @media(max-width:760px){order:2;flex-basis:100%;}
`;
const Tools = styled.div`display:flex;flex:0 0 auto;align-items:center;gap:2px;margin-left:auto;`;
const Quiet = styled(PanelAction)`
  border-color:transparent;background:transparent;font-weight:700;
  &[aria-expanded='true'] svg{transform:rotate(180deg);}
  @media(max-width:760px){min-height:44px;padding:0 8px;}
`;
const Days = styled.ul`
  display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;margin:0;padding:4px 16px 14px;list-style:none;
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

/** Faixa discreta com as horas de hoje e da semana e o cronômetro; os dias abrem sob demanda para ajuste. */
export function MyTimePanel() {
  const { current } = useOrganization();
  const { timer, elapsed, stopTimer } = useActiveTimer();
  const { timeDaysOpen } = useHomePreferences();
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
      <Strip>
        <Title><Clock3 size={15} aria-hidden="true" /><h2 id="home-my-time">Meu Tempo</h2></Title>
        {weekQuery.data && (
          <>
            <Figure>
              Hoje <strong>{formatHm(todaySeconds)}</strong> de {goal} ({percent}%)
              <Progress
                role="progressbar"
                aria-label="Horas de hoje em relação à meta"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, percent)}
                aria-valuetext={`${formatHm(todaySeconds)} de ${goal}`}
              ><div style={{ width: `${Math.min(100, percent)}%` }} /></Progress>
            </Figure>
            <Figure>Semana <strong>{formatHm(weekSeconds)}</strong></Figure>
            <Timer role="group" aria-label="Cronômetro">
              {timer ? (
                <>
                  <strong title={timer.workItemTitle}>{timer.workItemTitle ?? 'Tarefa'}</strong>
                  <time>{formatClock(elapsed)}</time>
                  <PanelAction
                    as={ActionButton}
                    type="button"
                    aria-label="Parar cronômetro"
                    loading={stopTimer.isPending}
                    loadingLabel="Parando cronômetro"
                    onClick={() => stopTimer.mutate(timer.workItemId)}
                  ><Square size={12} />Parar</PanelAction>
                </>
              ) : 'Nenhum cronômetro em andamento.'}
            </Timer>
          </>
        )}
        <Tools>
          {weekQuery.data && (
            <Quiet type="button" aria-label="Dias da semana" aria-expanded={timeDaysOpen} aria-controls="home-my-time-days" onClick={() => setTimeDaysOpen(!timeDaysOpen)}>
              Dias<ChevronDown size={14} aria-hidden="true" />
            </Quiet>
          )}
          <Quiet type="button" onClick={() => setWeekOpen(true)}><CalendarRange size={14} aria-hidden="true" />Ver semana</Quiet>
        </Tools>
      </Strip>

      {weekQuery.isError && !weekQuery.data ? (
        <PanelMessage role="alert">
          Não foi possível carregar suas horas.
          <PanelAction as={ActionButton} type="button" loadingLabel="Carregando suas horas" onClick={() => refetch()}>Tentar novamente</PanelAction>
        </PanelMessage>
      ) : !weekQuery.data ? <PanelMessage role="status">Carregando suas horas...</PanelMessage> : (
        <div id="home-my-time-days" hidden={!timeDaysOpen}>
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
        </div>
      )}

      <MyTimeDialog open={weekOpen} onClose={() => setWeekOpen(false)} onChanged={() => refetch()} />
      <DayAdjustDialog day={adjustDay} onClose={() => setAdjustDay(null)} onChanged={() => refetch()} />
    </Panel>
  );
}
