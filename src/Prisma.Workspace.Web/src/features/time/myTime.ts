export interface DailyTime {
  date: string;
  totalSeconds: number;
  totalHours: number;
}

export interface WeeklyTime {
  weekStart: string;
  days: DailyTime[];
}

/** Meta diária exibida em Meu Tempo. */
export const DAILY_GOAL_SECONDS = 8 * 3600;

/** Dia corrente no mesmo fuso em que o servidor agrupa os lançamentos (TimeTrackingDay). */
export const todayInBrazil = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);

export const formatDayLabel = (date: string) => {
  const day = new Date(`${date}T12:00:00`);
  const weekday = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][day.getDay()];
  return `${weekday} ${String(day.getDate()).padStart(2, '0')}/${String(day.getMonth() + 1).padStart(2, '0')}`;
};

export const formatWeekLabel = (weekStart: string) => {
  const day = new Date(`${weekStart}T12:00:00`);
  return `Semana de ${String(day.getDate()).padStart(2, '0')}/${String(day.getMonth() + 1).padStart(2, '0')}`;
};

export const formatHm = (seconds: number) => {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
};

export const formatClock = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');

export const weekTotalSeconds = (week?: WeeklyTime | null) =>
  (week?.days ?? []).reduce((total, day) => total + day.totalSeconds, 0);
