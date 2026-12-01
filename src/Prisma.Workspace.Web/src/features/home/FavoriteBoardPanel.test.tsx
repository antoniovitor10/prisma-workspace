import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/api';
import { theme } from '../../styles/theme';
import { homeBoardTabs, readBoardPreferences, recordBoardOpened, resolveHomeBoard, setFavoriteBoard } from '../board/boardPreferences';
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
      favoriteBoardId: null, homeBoardId: null, pickedBoardId: null,
      usage: {
        'board-1': { count: 2, lastOpenedAt: '2026-11-30T10:00:00.000Z' },
        'board-2': { count: 2, lastOpenedAt: '2026-11-29T10:00:00.000Z' },
      },
    };
    expect(resolveHomeBoard(boards, preferences).board?.id).toBe('board-1');
    localStorage.setItem('prisma_workspace_board_preferences:org-1:user-1', '{quebrado');
    expect(readBoardPreferences()).toEqual({ favoriteBoardId: null, usage: {}, homeBoardId: null, pickedBoardId: null });
  });
});

describe('troca de quadro no Início', () => {
  const manyBoards = [
    ...boards,
    { id: 'board-3', name: 'Quadro principal', projectId: 'project-1' },
    { id: 'board-4', name: 'Quadro principal', projectId: 'project-2' },
    { id: 'board-5', name: 'Homologação', projectId: 'project-2' },
    { id: 'board-6', name: 'Infraestrutura', projectId: 'project-1' },
  ];
  const tabs = () => within(screen.getByRole('tablist', { name: 'Trocar quadro' })).getAllByRole('tab');
  const tabTexts = () => tabs().map(tab => tab.textContent);
  const shown = () => screen.getByRole('tab', { selected: true });

  it('troca com um clique, mostra o projeto, mantém o favorito e lembra a visão', async () => {
    setFavoriteBoard('board-2');
    renderPanel();
    await screen.findByRole('region', { name: 'Sustentação' });
    expect(tabTexts()).toEqual(['Sustentação (favorito)Aplicativo', 'PlanejamentoPortal']);
    expect(shown()).toHaveTextContent('Sustentação');

    fireEvent.click(screen.getByRole('tab', { name: /Planejamento/ }));
    expect(await screen.findByRole('region', { name: 'Planejamento' })).toBeInTheDocument();
    expect(shown()).toHaveTextContent('Planejamento');
    expect(await screen.findByRole('tabpanel', { name: /Planejamento/ })).toBeInTheDocument();
    expect(tabTexts()).toEqual(['Sustentação (favorito)Aplicativo', 'PlanejamentoPortal']);
    expect(api.getBoardStages).toHaveBeenLastCalledWith('board-1');
    // A estrela é do quadro exibido; o favorito não mudou.
    expect(screen.getByRole('button', { name: 'Quadro favorito' })).toHaveAttribute('aria-pressed', 'false');
    expect(readBoardPreferences().favoriteBoardId).toBe('board-2');

    cleanup();
    renderPanel();
    expect(await screen.findByRole('region', { name: 'Planejamento' })).toBeInTheDocument();
    expect(readBoardPreferences().favoriteBoardId).toBe('board-2');
  });

  it('a estrela marca o quadro exibido e desmarcar mantém a visão', async () => {
    setFavoriteBoard('board-2');
    renderPanel();
    fireEvent.click(await screen.findByRole('tab', { name: /Planejamento/ }));
    const star = screen.getByRole('button', { name: 'Quadro favorito' });
    fireEvent.click(star);
    expect(readBoardPreferences().favoriteBoardId).toBe('board-1');
    expect(tabTexts()).toEqual(['Planejamento (favorito)Portal', 'SustentaçãoAplicativo']);
    fireEvent.click(star);
    expect(readBoardPreferences().favoriteBoardId).toBeNull();
    expect(screen.getByRole('region', { name: 'Planejamento' })).toBeInTheDocument();
  });

  it('marcar favorito em outra tela volta a ser a visão do Início', async () => {
    setFavoriteBoard('board-2');
    renderPanel();
    fireEvent.click(await screen.findByRole('tab', { name: /Planejamento/ }));
    act(() => setFavoriteBoard('board-2'));
    expect(await screen.findByRole('region', { name: 'Sustentação' })).toBeInTheDocument();
  });

  it('abas andam por setas, Home e End sem trocar o quadro até confirmar', async () => {
    setFavoriteBoard('board-2');
    renderPanel();
    const first = await screen.findByRole('tab', { name: /Sustentação/ });
    const second = screen.getByRole('tab', { name: /Planejamento/ });
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(second).toHaveFocus();
    expect(shown()).toBe(first);
    fireEvent.keyDown(second, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'End' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'Home' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(second).toHaveFocus();
    fireEvent.click(second);
    expect(await screen.findByRole('region', { name: 'Planejamento' })).toBeInTheDocument();
  });

  it('outros quadros: busca sem acento, agrupa por projeto e a escolha entra nas abas', async () => {
    vi.mocked(api.getBoards).mockResolvedValue(manyBoards);
    setFavoriteBoard('board-2');
    recordBoardOpened('board-1');
    renderPanel();
    await screen.findByRole('region', { name: 'Sustentação' });
    expect(tabTexts()).toEqual([
      'Sustentação (favorito)Aplicativo', 'PlanejamentoPortal', 'Quadro principalPortal', 'Quadro principalAplicativo',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Outros quadros' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Outros quadros' }));
    expect(dialog.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['Aplicativo', 'Portal']);
    expect(within(dialog.getByRole('region', { name: 'Portal' })).getAllByRole('button').map(button => button.textContent))
      .toEqual(['Planejamento', 'Quadro principal', 'Infraestrutura']);
    expect(dialog.getByRole('button', { name: /Sustentação/ })).toHaveAttribute('aria-current', 'true');

    const search = dialog.getByRole('searchbox', { name: 'Buscar quadro ou projeto' });
    fireEvent.change(search, { target: { value: 'nada disso' } });
    expect(dialog.getByRole('status')).toHaveTextContent('Nenhum quadro encontrado.');
    fireEvent.change(search, { target: { value: 'homologacao' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Homologação' }));

    expect(await screen.findByRole('region', { name: 'Homologação' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const after = ['Sustentação (favorito)Aplicativo', 'PlanejamentoPortal', 'Quadro principalPortal', 'HomologaçãoAplicativo'];
    expect(tabTexts()).toEqual(after);
    // Voltar ao favorito não tira da faixa o quadro recém-escolhido.
    fireEvent.click(screen.getByRole('tab', { name: /Sustentação/ }));
    expect(tabTexts()).toEqual(after);
    expect(readBoardPreferences().favoriteBoardId).toBe('board-2');
  });

  it('com um quadro só não há abas nem outros quadros', async () => {
    vi.mocked(api.getBoards).mockResolvedValue([boards[1]]);
    setFavoriteBoard('board-2');
    renderPanel();
    await screen.findByRole('region', { name: 'Sustentação' });
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Outros quadros' })).not.toBeInTheDocument();
  });

  it('dados antigos valem e visão inválida ou sem acesso volta ao favorito', () => {
    const key = 'prisma_workspace_board_preferences:org-1:user-1';
    localStorage.setItem(key, JSON.stringify({ favoriteBoardId: 'board-2', usage: { 'board-1': { count: 2, lastOpenedAt: '2026-11-30T10:00:00.000Z' } } }));
    expect(resolveHomeBoard(boards, readBoardPreferences())).toMatchObject({ board: boards[1], isFavorite: true });
    localStorage.setItem(key, JSON.stringify({ favoriteBoardId: 'board-2', usage: [], homeBoardId: 42, pickedBoardId: {} }));
    expect(readBoardPreferences()).toEqual({ favoriteBoardId: 'board-2', usage: {}, homeBoardId: null, pickedBoardId: null });
    localStorage.setItem(key, JSON.stringify({ favoriteBoardId: 'board-2', homeBoardId: 'excluido', pickedBoardId: 'excluido' }));
    expect(resolveHomeBoard(boards, readBoardPreferences()).board?.id).toBe('board-2');
    expect(homeBoardTabs(boards, readBoardPreferences(), 'board-2').map(board => board.id)).toEqual(['board-2', 'board-1']);
    for (const invalid of ['null', '[]', '"texto"', '7']) {
      localStorage.setItem(key, invalid);
      expect(readBoardPreferences()).toEqual({ favoriteBoardId: null, usage: {}, homeBoardId: null, pickedBoardId: null });
    }
  });
});
