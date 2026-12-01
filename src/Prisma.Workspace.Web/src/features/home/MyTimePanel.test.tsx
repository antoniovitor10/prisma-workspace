import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/api';
import { theme } from '../../styles/theme';
import { OrganizationStateContext, type OrganizationStateValue } from '../organizations/OrganizationState';
import { formatDayLabel, formatHm, todayInBrazil } from '../time/myTime';
import { readHomePreferences } from './homePreferences';
import { MyTimePanel } from './MyTimePanel';

vi.mock('../../preview', () => ({ previewMode: false }));

const organization: OrganizationStateValue['organizations'][number] = {
  id: 'org-1', name: 'Prisma Labs', slug: 'prisma-labs', isActive: true,
  locale: 'pt-BR', timeZone: 'America/Sao_Paulo', weekStartDay: 1, role: 1, isAdministrator: true,
};
const today = todayInBrazil();
const addDays = (date: string, days: number) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
const weekOf = (todaySeconds: number) => ({
  weekStart: addDays(today, -1),
  days: Array.from({ length: 7 }, (_, index) => {
    const seconds = index === 0 ? 3 * 3600 : index === 1 ? todaySeconds : 0;
    return { date: addDays(today, index - 1), totalSeconds: seconds, totalHours: seconds / 3600 };
  }),
});

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <OrganizationStateContext.Provider value={{ organizations: [organization], current: organization, switchOrganization: vi.fn() }}>
          <MyTimePanel />
        </OrganizationStateContext.Provider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const panel = () => screen.findByRole('region', { name: 'Meu Tempo' });

const openDays = async () => fireEvent.click(await screen.findByRole('button', { name: 'Dias da semana' }));

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, 'getMyWeeklyTime').mockResolvedValue(weekOf(2 * 3600));
  vi.spyOn(api, 'getMyActiveTimer').mockResolvedValue(null);
  vi.spyOn(api, 'getDailyByTask').mockResolvedValue([]);
  vi.spyOn(api, 'getJustifications').mockResolvedValue([]);
  vi.spyOn(api, 'getBoards').mockResolvedValue([{ id: 'board-1', name: 'Sustentação' }]);
  vi.spyOn(api, 'getWorkItems').mockResolvedValue([{ id: 'item-1', title: 'Corrigir login' }]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Meu Tempo no Início', () => {
  it('mostra hoje, semana e meta numa faixa, com os dias recolhidos', async () => {
    renderPanel();
    const region = within(await panel());
    expect(await region.findByText(/Hoje/)).toHaveTextContent('Hoje 2h00 de 8h00 (25%)');
    expect(region.getByText(/^Semana/)).toHaveTextContent('Semana 5h00');
    expect(region.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    expect(region.getByRole('group', { name: 'Cronômetro' })).toHaveTextContent('Nenhum cronômetro em andamento.');
    expect(region.getByRole('button', { name: 'Dias da semana' })).toHaveAttribute('aria-expanded', 'false');
    expect(region.queryByRole('list')).not.toBeInTheDocument();
  });

  it('abre os dias sob demanda e lembra se ficaram abertos ou recolhidos', async () => {
    renderPanel();
    await openDays();
    const toggle = screen.getByRole('button', { name: 'Dias da semana' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('list')).getAllByRole('button')).toHaveLength(7);
    expect(screen.getByRole('button', { name: `Ajustar ${formatDayLabel(today)}: 2h00` })).toHaveAttribute('aria-current', 'date');

    cleanup();
    renderPanel();
    expect(await screen.findByRole('list', { name: 'Horas por dia da semana' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Dias da semana' }));
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(readHomePreferences().timeDaysOpen).toBe(false);
  });

  it('mostra o cronômetro em andamento e para por ali', async () => {
    vi.mocked(api.getMyActiveTimer).mockResolvedValue({
      workItemId: 'item-1', workItemTitle: 'Corrigir login', startedAt: new Date(Date.now() - 65_000).toISOString(),
    });
    const stop = vi.spyOn(api, 'stopTimer').mockImplementation(async () => {
      vi.mocked(api.getMyActiveTimer).mockResolvedValue(null);
      return null;
    });
    renderPanel();
    const timer = within(await within(await panel()).findByRole('group', { name: 'Cronômetro' }));
    expect(await timer.findByText('Corrigir login')).toBeVisible();
    expect(timer.getByText(/^00:01:\d{2}$/)).toBeVisible();
    fireEvent.click(timer.getByRole('button', { name: 'Parar cronômetro' }));
    await waitFor(() => expect(stop).toHaveBeenCalledWith('item-1'));
    expect(await screen.findByText('Nenhum cronômetro em andamento.')).toBeVisible();
    await waitFor(() => expect(api.getMyWeeklyTime).toHaveBeenCalledTimes(2));
  });

  it('ajusta o dia clicado e atualiza as horas', async () => {
    const create = vi.spyOn(api, 'createManualTimeEntry').mockImplementation(async () => {
      vi.mocked(api.getMyWeeklyTime).mockResolvedValue(weekOf(2.5 * 3600));
      return null;
    });
    renderPanel();
    await openDays();
    fireEvent.click(await screen.findByRole('button', { name: `Ajustar ${formatDayLabel(today)}: 2h00` }));
    const dialog = within(await screen.findByRole('dialog', { name: `Ajustar: ${formatDayLabel(today)}` }));
    fireEvent.change(await dialog.findByRole('combobox', { name: 'Tarefa' }), { target: { value: 'item-1' } });
    fireEvent.change(dialog.getByRole('spinbutton', { name: 'Minutos a adicionar' }), { target: { value: '30' } });
    fireEvent.change(dialog.getByLabelText('Início (horário de Brasília)'), { target: { value: '09:00' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Adicionar' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
      workItemId: 'item-1', startedAt: new Date(`${today}T09:00:00-03:00`).toISOString(),
      endedAt: new Date(`${today}T09:30:00-03:00`).toISOString(),
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/de 8h00 \(31%\)/)).toBeVisible();
  });

  it('sugere o primeiro horário livre do dia e mostra o conflito junto ao campo', async () => {
    const yesterday = addDays(today, -1);
    vi.mocked(api.getDailyByTask).mockResolvedValue([{ workItemId: 'item-1', title: 'Corrigir login', seconds: 3600, entries: [{
      id: 'entry-1', startedAt: `${yesterday}T09:00:00-03:00`, endedAt: `${yesterday}T10:00:00-03:00`, durationSeconds: 3600,
    }] }]);
    const create = vi.spyOn(api, 'createManualTimeEntry').mockRejectedValue(new Error('Este período se sobrepõe a outro apontamento seu.'));
    renderPanel();
    await openDays();
    fireEvent.click(await screen.findByRole('button', { name: `Ajustar ${formatDayLabel(yesterday)}: 3h00` }));
    const dialog = within(await screen.findByRole('dialog', { name: `Ajustar: ${formatDayLabel(yesterday)}` }));
    const start = await dialog.findByLabelText('Início (horário de Brasília)');
    fireEvent.change(dialog.getByRole('combobox', { name: 'Tarefa' }), { target: { value: 'item-1' } });
    fireEvent.change(dialog.getByRole('spinbutton', { name: 'Minutos a adicionar' }), { target: { value: '30' } });
    await waitFor(() => expect(start).toHaveValue('10:00'));
    fireEvent.click(dialog.getByRole('button', { name: 'Adicionar' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
      startedAt: new Date(`${yesterday}T10:00:00-03:00`).toISOString(),
    })));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Este período se sobrepõe a outro apontamento seu.');
    expect(start).toBeInvalid();
    expect(start).toHaveAccessibleDescription('Este período se sobrepõe a outro apontamento seu.');
    // A mensagem é do ajuste: não aparece na aba de justificativa.
    fireEvent.click(dialog.getByRole('button', { name: 'Justificar o dia' }));
    expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('abre a semana completa e avisa quando o ajuste falha', async () => {
    vi.spyOn(api, 'createManualTimeEntry').mockRejectedValue(new Error('O lançamento se sobrepõe a outro.'));
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver semana' }));
    const week = within(await screen.findByRole('dialog', { name: 'Meu Tempo' }));
    fireEvent.click((await week.findAllByRole('button', { name: 'Ajustar' }))[1]);
    const day = within(await screen.findByRole('dialog', { name: `Ajustar: ${formatDayLabel(today)}` }));
    fireEvent.change(await day.findByRole('combobox', { name: 'Tarefa' }), { target: { value: 'item-1' } });
    fireEvent.change(day.getByRole('spinbutton', { name: 'Minutos a adicionar' }), { target: { value: '10' } });
    fireEvent.click(day.getByRole('button', { name: 'Adicionar' }));
    expect(await day.findByRole('alert')).toHaveTextContent('O lançamento se sobrepõe a outro.');
  });

  it('erro ao carregar não derruba o painel e permite tentar de novo', async () => {
    vi.mocked(api.getMyWeeklyTime).mockRejectedValueOnce(new Error('falhou'));
    renderPanel();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar suas horas.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText(/de 8h00 \(25%\)/)).toBeVisible();
  });

  it('formata minutos sem produzir 60 minutos', () => {
    expect(formatHm(3599)).toBe('1h00');
    expect(formatHm(180)).toBe('0h03');
  });
});
