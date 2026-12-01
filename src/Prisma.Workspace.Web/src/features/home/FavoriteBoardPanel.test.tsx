import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/api';
import { theme } from '../../styles/theme';
import { readBoardPreferences, recordBoardOpened, resolveHomeBoard, setFavoriteBoard } from '../board/boardPreferences';
import { FavoriteBoardPanel } from './FavoriteBoardPanel';

vi.mock('../board/useBoardRealtime', () => ({ useBoardRealtime: () => undefined }));
vi.mock('../../components/TaskDetailDrawer', () => ({
  TaskDetailDrawer: ({ item, onOpenChange }: { item: { title: string }; onOpenChange: (open: boolean) => void }) => (
    <div role="dialog" aria-label={item.title}><button type="button" onClick={() => onOpenChange(false)}>Fechar detalhe</button></div>
  ),
}));

const boards = [
  { id: 'board-1', name: 'Planejamento', projectId: 'project-1' },
  { id: 'board-2', name: 'Sustentação', projectId: 'project-2' },
];
const card = (index: number) => ({
  id: `item-${index}`, number: index, boardId: 'board-2', stageId: 'stage-1', kind: 5, title: `Card ${index}`, priority: 1,
  position: index * 100, createdAt: '2026-11-01T10:00:00Z',
});

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <FavoriteBoardPanel projects={[{ id: 'project-1', name: 'Portal' }, { id: 'project-2', name: 'Aplicativo' }]} />
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

let user = 'user-1';
let organization = 'org-1';

beforeEach(() => {
  user = 'user-1';
  organization = 'org-1';
  localStorage.clear();
  vi.spyOn(api, 'getUserId').mockImplementation(() => user);
  vi.spyOn(api, 'getOrganizationId').mockImplementation(() => organization);
  vi.spyOn(api, 'getBoards').mockResolvedValue(boards);
  vi.spyOn(api, 'getBoardStages').mockResolvedValue([
    { id: 'stage-2', name: 'Concluído', position: 2000 }, { id: 'stage-1', name: 'A fazer', position: 1000 },
  ]);
  vi.spyOn(api, 'getWorkItems').mockResolvedValue([
    { ...card(1), responsibleId: 'user-1', dueDate: '2026-12-05' }, ...[2, 3, 4, 5, 6, 7].map(card),
  ]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([{ id: 'user-1', displayName: 'Pessoa Teste' }]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('quadro favorito no Início', () => {
  it('mostra colunas em ordem, cards com responsável e prazo e o link do quadro favorito', async () => {
    setFavoriteBoard('board-2');
    renderPanel();
    const region = within(await screen.findByRole('region', { name: 'Sustentação' }));
    expect(region.getByText('Aplicativo · Quadro favorito')).toBeVisible();
    const columns = await region.findAllByRole('heading', { level: 3 });
    expect(columns.map(column => column.textContent)).toEqual(['A fazer7', 'Concluído0']);
    const first = region.getByRole('button', { name: /#1\s*Card 1/ });
    expect(first).toHaveTextContent('05 de dez');
    await waitFor(() => expect(first).toHaveTextContent('Pessoa Teste'));
    expect(region.queryByText('Card 6')).not.toBeInTheDocument();
    expect(region.getByText('Mais 2 no quadro.')).toBeVisible();
    expect(region.getByText('Sem cards.')).toBeVisible();
    expect(region.getByRole('link', { name: 'Abrir quadro' })).toHaveAttribute('href', '/boards/board-2');
    expect(api.getBoardStages).toHaveBeenCalledWith('board-2');
  });

  it('abre o detalhe do card e recarrega o quadro ao fechar', async () => {
    setFavoriteBoard('board-2');
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /Card 2/ }));
    expect(await screen.findByRole('dialog', { name: 'Card 2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar detalhe' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(api.getWorkItems).toHaveBeenCalledTimes(2));
  });

  it('sem favorito usa o quadro mais aberto e permite favoritá-lo pela estrela', async () => {
    recordBoardOpened('board-1');
    recordBoardOpened('board-2');
    recordBoardOpened('board-2');
    renderPanel();
    expect(await screen.findByRole('region', { name: 'Sustentação' })).toBeInTheDocument();
    expect(screen.getByText('Aplicativo · Quadro que você mais usa')).toBeVisible();
    const star = screen.getByRole('button', { name: 'Quadro favorito' });
    expect(star).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(star);
    expect(star).toHaveAttribute('aria-pressed', 'true');
    expect(readBoardPreferences().favoriteBoardId).toBe('board-2');
    expect(await screen.findByText('Aplicativo · Quadro favorito')).toBeVisible();
  });

  it('sem favorito nem uso orienta a escolher e aplica a escolha', async () => {
    renderPanel();
    const picker = await screen.findByRole('combobox', { name: 'Quadro favorito' });
    expect(within(picker).getAllByRole('option').map(option => option.textContent)).toEqual([
      'Selecione um quadro', 'Portal / Planejamento', 'Aplicativo / Sustentação',
    ]);
    fireEvent.change(picker, { target: { value: 'board-1' } });
    expect(await screen.findByRole('region', { name: 'Planejamento' })).toBeInTheDocument();
    expect(readBoardPreferences().favoriteBoardId).toBe('board-1');
  });

  it('favorito arquivado ou sem acesso avisa, cai no mais usado e pode ser desmarcado', async () => {
    recordBoardOpened('board-1');
    setFavoriteBoard('board-arquivado');
    renderPanel();
    expect(await screen.findByText(/Seu quadro favorito não está disponível/)).toBeVisible();
    expect(await screen.findByRole('region', { name: 'Planejamento' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar favorito' }));
    await waitFor(() => expect(screen.queryByText(/não está disponível/)).not.toBeInTheDocument());
    expect(readBoardPreferences().favoriteBoardId).toBeNull();
  });

  it('erro ao ler o quadro não quebra a tela e permite tentar de novo', async () => {
    setFavoriteBoard('board-2');
    vi.mocked(api.getWorkItems).mockRejectedValueOnce(new Error('sem acesso'));
    renderPanel();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar este quadro.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('button', { name: /Card 2/ })).toBeInTheDocument();
  });

  it('guarda um favorito por pessoa e por organização', () => {
    setFavoriteBoard('board-1');
    setFavoriteBoard('board-2');
    expect(readBoardPreferences().favoriteBoardId).toBe('board-2');
    organization = 'org-2';
    expect(readBoardPreferences().favoriteBoardId).toBeNull();
    organization = 'org-1';
    user = 'user-2';
    expect(readBoardPreferences().favoriteBoardId).toBeNull();
    user = 'user-1';
    expect(readBoardPreferences().favoriteBoardId).toBe('board-2');
  });

  it('empate de uso vai para o mais recente e conteúdo inválido vira vazio', () => {
    const preferences = {
      favoriteBoardId: null,
      usage: {
        'board-1': { count: 2, lastOpenedAt: '2026-11-30T10:00:00.000Z' },
        'board-2': { count: 2, lastOpenedAt: '2026-11-29T10:00:00.000Z' },
      },
    };
    expect(resolveHomeBoard(boards, preferences).board?.id).toBe('board-1');
    localStorage.setItem('prisma_workspace_board_preferences:org-1:user-1', '{quebrado');
    expect(readBoardPreferences()).toEqual({ favoriteBoardId: null, usage: {} });
  });
});
