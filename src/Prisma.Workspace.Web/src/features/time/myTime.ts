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

/**
 * Horário de início (HH:mm, Brasília) sugerido para somar minutos a um dia sem sobrepor os apontamentos dele:
 * a partir das 9h, senão antes das 9h. Hoje, prefere o que já passou, para não ocupar o horário do cronômetro.
 */
export const suggestStart = (
  day: string,
  minutes: number,
  entries: readonly { startedAt: string; endedAt?: string | null }[],
  now: Date = new Date(),
) => {
  const dayStart = Date.parse(`${day}T00:00:00-03:00`);
  const toMinute = (value: string) => (Date.parse(value) - dayStart) / 60_000;
  const busy = entries.map(entry => ({
    start: Math.floor(toMinute(entry.startedAt)),
    end: entry.endedAt ? Math.ceil(toMinute(entry.endedAt)) : Infinity,
  }));
  const nine = 9 * 60;
  const dayEnd = 24 * 60;
  const limit = day === todayInBrazil(now) ? Math.floor((now.getTime() - dayStart) / 60_000) : dayEnd;

  const firstFrom = (from: number, until: number) => {
    let start = from;
    for (const period of [...busy].sort((a, b) => a.start - b.start)) {
      if (period.end <= start) continue;
      if (period.start >= start + minutes) break;
      start = period.end;
    }
    return start + minutes <= until ? start : null;
  };
  const lastUntil = (until: number) => {
    let end = until;
    for (const period of [...busy].sort((a, b) => b.end - a.end)) {
      if (period.start >= end) continue;
      if (period.end <= end - minutes) break;
      end = period.start;
    }
    return end - minutes >= 0 ? end - minutes : null;
  };

  const start = firstFrom(nine, limit) ?? lastUntil(Math.min(nine, limit)) ?? firstFrom(nine, dayEnd) ?? nine;
  return `${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`;
};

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
