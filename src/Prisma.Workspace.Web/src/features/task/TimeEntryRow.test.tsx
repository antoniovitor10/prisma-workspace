import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../services/api';
import { theme } from '../../styles/theme';
import { TimeEntryRow, type TimeEntryRowData } from './TimeEntryRow';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** Datas sem fuso, para o teste valer em qualquer máquina (o campo usa o horário local). */
const entry: TimeEntryRowData = {
  id: 'entry-1',
  startedAt: new Date('2026-10-16T09:00:25').toISOString(),
  endedAt: new Date('2026-10-16T15:00:00').toISOString(),
  note: 'Ajuste manual',
  durationSeconds: 6 * 3600,
};

function show(data: TimeEntryRowData = entry, own = true) {
  const onChanged = vi.fn();
  render(<ThemeProvider theme={theme}><TimeEntryRow entry={data} own={own} onChanged={onChanged} /></ThemeProvider>);
  return onChanged;
}

it('diminui as horas mudando só o fim e preserva os segundos do início', async () => {
  const update = vi.spyOn(api, 'updateTimeEntry').mockResolvedValue(undefined);
  const onChanged = show();
  fireEvent.click(screen.getByRole('button', { name: /^Alterar apontamento/ }));
  fireEvent.change(screen.getByLabelText('Novo fim'), { target: { value: '2026-10-16T11:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar apontamento' }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  expect(update).toHaveBeenCalledWith('entry-1', {
    startedAt: entry.startedAt, endedAt: new Date('2026-10-16T11:00').toISOString(), note: 'Ajuste manual',
  });
});

it('recusa fim antes do início sem chamar a API', () => {
  const update = vi.spyOn(api, 'updateTimeEntry').mockResolvedValue(undefined);
  show();
  fireEvent.click(screen.getByRole('button', { name: /^Alterar apontamento/ }));
  fireEvent.change(screen.getByLabelText('Novo fim'), { target: { value: '2026-10-16T08:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar apontamento' }));
  expect(screen.getByRole('alert')).toHaveTextContent('O fim deve ser maior que o início.');
  expect(update).not.toHaveBeenCalled();
});

it('só exclui depois da confirmação', async () => {
  const remove = vi.spyOn(api, 'deleteTimeEntry').mockResolvedValue(undefined);
  const onChanged = show();
  fireEvent.click(screen.getByRole('button', { name: /^Excluir apontamento/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(remove).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: /^Excluir apontamento/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  expect(remove).toHaveBeenCalledWith('entry-1');
});

it('mostra o erro da API e mantém o formulário aberto', async () => {
  vi.spyOn(api, 'updateTimeEntry').mockRejectedValue(new Error('Sem permissão.'));
  const onChanged = show();
  fireEvent.click(screen.getByRole('button', { name: /^Alterar apontamento/ }));
  fireEvent.change(screen.getByLabelText('Novo fim'), { target: { value: '2026-10-16T11:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar apontamento' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem permissão.');
  expect(screen.getByLabelText('Novo fim')).toBeInTheDocument();
  expect(onChanged).not.toHaveBeenCalled();
});

it.each([
  ['de outra pessoa', entry, false],
  ['em andamento', { ...entry, endedAt: null }, true],
] as const)('não oferece alterar nem excluir o apontamento %s', (_, data, own) => {
  show(data, own);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('mostra o conflito de horário junto aos campos da correção e mantém o que foi digitado', async () => {
  vi.spyOn(api, 'updateTimeEntry').mockRejectedValue(new Error('Este período se sobrepõe a outro apontamento seu.'));
  show();
  fireEvent.click(screen.getByRole('button', { name: /^Alterar apontamento/ }));
  fireEvent.change(screen.getByLabelText('Novo fim'), { target: { value: '2026-10-16T16:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar apontamento' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Este período se sobrepõe a outro apontamento seu.');
  expect(screen.getByLabelText('Novo fim')).toBeInvalid();
  expect(screen.getByLabelText('Novo fim')).toHaveAccessibleDescription('Este período se sobrepõe a outro apontamento seu.');
  expect(screen.getByLabelText('Novo fim')).toHaveValue('2026-10-16T16:00');
});
