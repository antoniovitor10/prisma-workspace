import { describe, expect, it } from 'vitest';
import { suggestStart } from './myTime';

const day = '2026-10-16';
const at = (time: string, date = day) => `${date}T${time}-03:00`;
const period = (start: string, end?: string) => ({ startedAt: at(start), endedAt: end ? at(end) : null });
const tomorrow = new Date('2026-10-17T12:00:00-03:00');

describe('suggestStart', () => {
  it('sem apontamento no dia, começa às 9h', () => {
    expect(suggestStart(day, 30, [], tomorrow)).toBe('09:00');
  });

  it('encaixa depois do que já existe e aproveita o intervalo em que cabe', () => {
    const entries = [period('13:00:00', '14:00:00'), period('09:00:00', '10:00:25')];
    expect(suggestStart(day, 60, entries, tomorrow)).toBe('10:01');
    expect(suggestStart(day, 179, entries, tomorrow)).toBe('10:01');
    expect(suggestStart(day, 180, entries, tomorrow)).toBe('14:00');
  });

  it('usa o instante, qualquer que seja o fuso de quem gravou', () => {
    expect(suggestStart(day, 30, [{ startedAt: '2026-10-16T12:00:00Z', endedAt: '2026-10-16T13:00:00+00:00' }], tomorrow)).toBe('10:00');
  });

  it('apontamentos antigos sobrepostos não abrem um intervalo falso', () => {
    expect(suggestStart(day, 30, [period('09:00:00', '12:00:00'), period('09:30:00', '10:00:00')], tomorrow)).toBe('12:00');
  });

  it('hoje, prefere o que já passou ao horário do cronômetro que vai começar', () => {
    const now = new Date(at('11:20:40'));
    expect(suggestStart(day, 60, [period('09:00:00', '11:00:00')], now)).toBe('08:00');
    expect(suggestStart(day, 20, [period('09:00:00', '11:00:00')], now)).toBe('11:00');
    expect(suggestStart(day, 60, [], new Date(at('00:30:00')))).toBe('09:00');
  });

  it('com cronômetro em andamento, só sugere antes dele', () => {
    const now = new Date(at('15:00:00'));
    expect(suggestStart(day, 60, [period('10:30:00')], now)).toBe('09:00');
    expect(suggestStart(day, 120, [period('10:30:00')], now)).toBe('07:00');
  });

  it('considera o apontamento que veio da véspera ou termina no dia seguinte', () => {
    expect(suggestStart(day, 60, [
      { startedAt: at('22:00:00', '2026-10-15'), endedAt: at('09:30:00') },
      { startedAt: at('10:30:00'), endedAt: at('02:00:00', '2026-10-17') },
    ], tomorrow)).toBe('09:30');
  });

  it('sem espaço no dia, mantém 9h para o servidor explicar o conflito', () => {
    expect(suggestStart(day, 60, [{ startedAt: at('00:00:00'), endedAt: at('00:00:00', '2026-10-17') }], tomorrow)).toBe('09:00');
  });
});
