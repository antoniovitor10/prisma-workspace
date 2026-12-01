import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'styled-components';
import { afterEach, expect, it, vi } from 'vitest';
import { theme } from '../../styles/theme';
import { api } from '../../services/api';
import { TaskTimePanel } from './TaskTimePanel';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('permite iniciar nesta tarefa quando existe cronometro em outra', async () => {
  vi.spyOn(api, 'getTimeEntriesByWorkItem').mockResolvedValue([]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue({ id: 'timer', workItemId: 'outra', userId: 'user', startedAt: '2026-09-22T10:00:00Z' });
  const start = vi.spyOn(api, 'startTimer').mockResolvedValue(undefined);
  const stop = vi.spyOn(api, 'stopTimer').mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><ThemeProvider theme={theme}><TaskTimePanel workItemId="atual" realizedHours={0}/></ThemeProvider></QueryClientProvider>);
  await screen.findByText(/encerrado automaticamente/);
  const button = screen.getByRole('button', { name: 'Iniciar cronômetro' });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  await waitFor(() => expect(start).toHaveBeenCalledWith('atual'));
  // A troca pertence ao servidor: nao encerrar o anterior em uma chamada separada.
  expect(stop).not.toHaveBeenCalled();
});

it('resume o tempo por responsavel e deixa cada intervalo no log', async () => {
  vi.spyOn(api, 'getTimeEntriesByWorkItem').mockResolvedValue([
    { id: 'entry-1', workItemId: 'atual', userId: 'user-1', startedAt: '2026-09-22T10:00:00Z', endedAt: '2026-09-22T11:00:00Z', durationSeconds: 3600 },
    { id: 'entry-2', workItemId: 'atual', userId: 'user-1', startedAt: '2026-09-22T12:00:00Z', endedAt: '2026-09-22T12:30:00Z', durationSeconds: 1800 },
    { id: 'entry-3', workItemId: 'atual', userId: 'user-2', startedAt: '2026-09-22T09:00:00Z', endedAt: '2026-09-22T11:00:00Z', durationSeconds: 7200 },
  ]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([
    { id: 'user-1', displayName: 'Barbara Menezes' },
    { id: 'user-2', displayName: 'Vinicius Bispo' },
  ]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

  render(<QueryClientProvider client={client}><ThemeProvider theme={theme}><TaskTimePanel workItemId="atual" realizedHours={3.5}/></ThemeProvider></QueryClientProvider>);

  const summary = await screen.findByRole('region', { name: 'Tempo geral por responsável' });
  await waitFor(() => expect(summary).toHaveTextContent('Barbara Menezes'));
  expect(summary).toHaveTextContent('1h 30min');
  expect(summary).toHaveTextContent('Vinicius Bispo');
  expect(summary).toHaveTextContent('2h 00min');
  expect(summary).toHaveTextContent('Início:');
  expect(summary).toHaveTextContent('Fim:');

  const log = screen.getByText('Log de apontamentos (3)').closest('details');
  expect(log).not.toHaveAttribute('open');
  fireEvent.click(screen.getByText('Log de apontamentos (3)'));
  expect(log).toHaveAttribute('open');
});

it('no log, só o dono altera ou exclui o apontamento', async () => {
  vi.spyOn(api, 'getUserId').mockReturnValue('user-1');
  vi.spyOn(api, 'getTimeEntriesByWorkItem').mockResolvedValue([
    { id: 'entry-1', workItemId: 'atual', userId: 'user-1', startedAt: '2026-09-22T10:00:00Z', endedAt: '2026-09-22T11:00:00Z', durationSeconds: 3600 },
    { id: 'entry-2', workItemId: 'atual', userId: 'user-2', startedAt: '2026-09-22T09:00:00Z', endedAt: '2026-09-22T11:00:00Z', durationSeconds: 7200 },
  ]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
  const remove = vi.spyOn(api, 'deleteTimeEntry').mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><ThemeProvider theme={theme}><TaskTimePanel workItemId="atual" realizedHours={3}/></ThemeProvider></QueryClientProvider>);

  fireEvent.click(await screen.findByText('Log de apontamentos (2)'));
  fireEvent.click(screen.getByRole('button', { name: /^Excluir apontamento/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('entry-1'));
});

it('identifica visualmente o início e o fim do apontamento manual', async () => {
  vi.spyOn(api, 'getTimeEntriesByWorkItem').mockResolvedValue([]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ThemeProvider theme={theme}><TaskTimePanel workItemId="atual" realizedHours={0}/></ThemeProvider></QueryClientProvider>);
  for (const [name, text] of [['Início do apontamento', 'Início'], ['Fim do apontamento', 'Fim']]) {
    const input = screen.getByLabelText(name) as HTMLInputElement;
    expect(Array.from(input.labels ?? []).map(label => label.textContent?.trim())).toContain(text);
    expect(screen.getByText(text, { exact: true })).toBeVisible();
  }
  await screen.findByText('Nenhum cronômetro ativo nesta sessão.');
});

it('mostra o conflito de horário junto aos campos do lançamento manual', async () => {
  vi.spyOn(api, 'getTimeEntriesByWorkItem').mockResolvedValue([]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
  const message = 'Este período se sobrepõe ao seu apontamento na tarefa "Corrigir login", de 16/10/2026 09:00 às 10:00.';
  const create = vi.spyOn(api, 'createManualTimeEntry').mockRejectedValueOnce(new Error(message)).mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><ThemeProvider theme={theme}><TaskTimePanel workItemId="atual" realizedHours={0}/></ThemeProvider></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Início do apontamento'), { target: { value: '2026-10-16T09:30' } });
  fireEvent.change(screen.getByLabelText('Fim do apontamento'), { target: { value: '2026-10-16T10:30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Registrar manualmente' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  for (const label of ['Início do apontamento', 'Fim do apontamento']) {
    expect(screen.getByLabelText(label)).toBeInvalid();
    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(message);
  }
  expect(screen.getByLabelText('Fim do apontamento')).toHaveValue('2026-10-16T10:30');

  const submit = screen.getByRole('button', { name: 'Registrar manualmente' });
  await waitFor(() => expect(submit).not.toHaveAttribute('aria-busy', 'true'));
  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(create).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText('Início do apontamento')).toBeValid();
});
