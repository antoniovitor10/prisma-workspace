import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readBoardPreferences } from '../features/board/boardPreferences';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import { Kanban } from './Kanban';

vi.mock('../preview', () => ({ previewMode: false }));
vi.mock('../features/board/useBoardRealtime', () => ({ useBoardRealtime: () => undefined }));

const PROJETO = 'project-1';

async function renderQuadro() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <MemoryRouter initialEntries={['/boards/board-1']}>
            <Routes><Route path="/boards/:boardId" element={<Kanban />} /></Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  });
  await screen.findByRole('button', { name: 'Editar coluna A fazer' });
}

beforeEach(() => {
  localStorage.clear();
  notifyManager.setScheduler(queueMicrotask);
  notifyManager.setNotifyFunction(callback => act(callback));
  vi.spyOn(api, 'getBoards').mockResolvedValue([
    { id: 'board-1', name: 'Sustentação', projectId: PROJETO }, { id: 'board-2', name: 'Planejamento', projectId: PROJETO },
  ]);
  vi.spyOn(api, 'getBoardStages').mockResolvedValue([
    { id: 'stage-1', projectId: PROJETO, name: 'A fazer', position: 1000, category: 1 },
    { id: 'stage-2', projectId: PROJETO, name: 'Concluído', position: 2000, category: 5 },
  ]);
  vi.spyOn(api, 'getWorkItems').mockResolvedValue([]);
  vi.spyOn(api, 'getProject').mockResolvedValue({ id: PROJETO, key: 'DEMO', teams: [] });
  vi.spyOn(api, 'getProjectSprints').mockResolvedValue([
    { id: 'sprint-planejada', name: 'Sprint 2', status: 1 },
    { id: 'sprint-ativa', name: 'Sprint 1', status: 2 },
    { id: 'sprint-encerrada', name: 'Sprint 0', status: 3 },
    { id: 'sprint-cancelada', name: 'Sprint X', status: 4 },
  ]);
  vi.spyOn(api, 'getTags').mockResolvedValue([]);
  vi.spyOn(api, 'getSavedFilters').mockResolvedValue([]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([{ id: 'user-1', displayName: 'Pessoa Teste' }]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  notifyManager.setScheduler(callback => setTimeout(callback, 0));
  notifyManager.setNotifyFunction(callback => callback());
});

describe('quadro favorito no Kanban', () => {
  it('marca e desmarca pela estrela e registra o uso do quadro aberto', async () => {
    await renderQuadro();
    const star = screen.getByRole('button', { name: 'Quadro favorito' });
    expect(star).toHaveAttribute('aria-pressed', 'false');
    expect(readBoardPreferences().usage['board-1']?.count).toBe(1);
    fireEvent.click(star);
    expect(star).toHaveAttribute('aria-pressed', 'true');
    expect(readBoardPreferences().favoriteBoardId).toBe('board-1');

    fireEvent.change(screen.getByRole('combobox', { name: 'Selecionar quadro' }), { target: { value: 'board-2' } });
    await waitFor(() => expect(readBoardPreferences().usage['board-2']?.count).toBe(1));
    const other = await screen.findByRole('button', { name: 'Quadro favorito' });
    expect(other).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(other);
    expect(readBoardPreferences().favoriteBoardId).toBe('board-2');
    fireEvent.click(other);
    expect(readBoardPreferences().favoriteBoardId).toBeNull();
  });
});

describe('Novo Card fixo na coluna', () => {
  it('fica fora da lista que rola, acima dos cards, e a lista volta ao topo depois de criar', async () => {
    vi.mocked(api.getWorkItems).mockResolvedValue(Array.from({ length: 30 }, (_, index) => ({
      id: `item-${index}`, number: index, boardId: 'board-1', stageId: 'stage-1', kind: 5, title: `Card ${index}`, priority: 1,
      position: index * 100, createdAt: '2026-11-01T10:00:00Z',
    })));
    const criar = vi.spyOn(api, 'createWorkItem').mockResolvedValue('item-novo' as never);
    await renderQuadro();
    const column = document.querySelector<HTMLElement>('[data-stage-id="stage-1"]')!;
    const list = column.querySelector<HTMLElement>('[data-card-list]')!;
    const button = within(column).getByRole('button', { name: 'Novo Card' });
    expect(await within(list).findByText(/Card 29/)).toBeInTheDocument();
    expect(list).not.toContainElement(button);
    expect(button.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Coluna vazia também tem o botão.
    expect(within(document.querySelector<HTMLElement>('[data-stage-id="stage-2"]')!).getByRole('button', { name: 'Novo Card' })).toBeVisible();

    list.scrollTop = 500;
    fireEvent.click(button);
    fireEvent.change(await screen.findByPlaceholderText('Título do Card'), { target: { value: 'Card de cima' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Responsável principal da nova tarefa' }), { target: { value: 'user-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar Card' }));
    await waitFor(() => expect(criar).toHaveBeenCalledWith(expect.objectContaining({ title: 'Card de cima', stageId: 'stage-1', position: -100 })));
    await waitFor(() => expect(list.scrollTop).toBe(0));
  });
});

describe('Meu Tempo no Kanban', () => {
  it('o botão continua abrindo a semana', async () => {
    vi.spyOn(api, 'getMyWeeklyTime').mockResolvedValue({
      weekStart: '2026-11-30', days: [{ date: '2026-11-30', totalSeconds: 5400, totalHours: 1.5 }],
    });
    await renderQuadro();
    fireEvent.click(screen.getByRole('button', { name: 'Meu Tempo' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Meu Tempo' }));
    expect(await dialog.findByText('Semana de 30/11')).toBeVisible();
    expect(dialog.getAllByText('1h30')).toHaveLength(2);
    fireEvent.click(dialog.getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('sprint na criação do card', () => {
  async function abrirNovoCard() {
    fireEvent.click(screen.getAllByRole('button', { name: 'Novo Card' })[0]);
    fireEvent.change(await screen.findByPlaceholderText('Título do Card'), { target: { value: 'Corrigir login' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Responsável principal da nova tarefa' }), { target: { value: 'user-1' } });
    return screen.getByRole('combobox', { name: 'Sprint' });
  }

  it('oferece só sprints ativas e planejadas e envia a escolhida', async () => {
    const criar = vi.spyOn(api, 'createWorkItem').mockResolvedValue('item-novo' as never);
    await renderQuadro();
    const sprint = await abrirNovoCard();
    await waitFor(() => expect(within(sprint).getAllByRole('option').map(option => option.textContent)).toEqual([
      'Product Backlog', 'Sprint 1 (ativa)', 'Sprint 2 (planejada)',
    ]));
    expect(sprint).toHaveValue('');
    fireEvent.change(sprint, { target: { value: 'sprint-planejada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar Card' }));
    await waitFor(() => expect(criar).toHaveBeenCalledWith(expect.objectContaining({ title: 'Corrigir login', sprintId: 'sprint-planejada' })));
  });

  it('sem escolha cria no Product Backlog e volta ao padrão depois de criar', async () => {
    const criar = vi.spyOn(api, 'createWorkItem').mockResolvedValue('item-novo' as never);
    await renderQuadro();
    fireEvent.change(await abrirNovoCard(), { target: { value: 'sprint-ativa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar Card' }));
    await waitFor(() => expect(screen.queryByPlaceholderText('Título do Card')).not.toBeInTheDocument());
    expect(await abrirNovoCard()).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Criar Card' }));
    await waitFor(() => expect(criar).toHaveBeenCalledTimes(2));
    expect(criar.mock.calls[1][0].sprintId).toBeUndefined();
  });

  it('mostra a recusa do servidor e mantém o formulário preenchido', async () => {
    const aviso = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    vi.spyOn(api, 'createWorkItem').mockRejectedValue(new Error('Sprint encerrada ou cancelada não aceita novas tarefas.'));
    await renderQuadro();
    fireEvent.change(await abrirNovoCard(), { target: { value: 'sprint-ativa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar Card' }));
    await waitFor(() => expect(aviso).toHaveBeenCalledWith('Sprint encerrada ou cancelada não aceita novas tarefas.'));
    expect(screen.getByPlaceholderText('Título do Card')).toHaveValue('Corrigir login');
  });
});
