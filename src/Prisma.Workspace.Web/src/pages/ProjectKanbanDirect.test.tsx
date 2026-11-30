import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import { Kanban } from './Kanban';
import { ProjectBoardView } from './ProjectWorkspace';

vi.mock('../preview', () => ({ previewMode: false }));
vi.mock('../features/board/useBoardRealtime', () => ({ useBoardRealtime: () => undefined }));
vi.mock('../layout/ContextBar', () => ({
  ContextBarInjector: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const PROJETO = 'project-1';

const quadros = [
  { id: 'board-1', name: 'Planejamento', projectId: PROJETO },
  { id: 'board-2', name: 'Sustentação', projectId: PROJETO },
  { id: 'board-outro', name: 'De outro projeto', projectId: 'project-9' },
];

const etapas = [
  { id: 'stage-1', projectId: PROJETO, name: 'A fazer', position: 1000, category: 1 },
  { id: 'stage-2', projectId: PROJETO, name: 'Concluído', position: 2000, category: 4 },
];

/** Um cartão de cada quadro: o Kanban do projeto tem de mostrar os dois. */
const cartoes = [
  { id: 'item-1', number: 1, boardId: 'board-1', title: 'Cartão do quadro um', stageId: 'stage-1', position: 1000, priority: 2, createdAt: '2026-09-01T10:00:00Z' },
  { id: 'item-2', number: 2, boardId: 'board-2', title: 'Cartão do quadro dois', stageId: 'stage-1', position: 2000, priority: 2, createdAt: '2026-09-02T10:00:00Z' },
];

function ContextoDoProjeto() {
  return <Outlet context={{ project: { id: PROJETO, key: 'DEMO', name: 'Produto Demo', boards: [], teams: [] } }} />;
}

async function renderRota(rota: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <MemoryRouter initialEntries={[rota]}>
            <Routes>
              {/* A rota real passa pelo invólucro que injeta a alternância Backlog/Quadro. */}
              <Route path="/projects/:projectId" element={<ContextoDoProjeto />}>
                <Route path="boards" element={<ProjectBoardView />} />
              </Route>
              <Route path="/boards/:boardId" element={<Kanban />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  });
}

beforeEach(() => {
  // Entrega as notificações dos mocks dentro do act inicial, antes de consultar os controles carregados.
  notifyManager.setScheduler(queueMicrotask);
  notifyManager.setNotifyFunction(callback => act(callback));
  vi.spyOn(api, 'getBoards').mockResolvedValue(quadros);
  vi.spyOn(api, 'getBoardStages').mockResolvedValue(etapas);
  vi.spyOn(api, 'getWorkItemsByProject').mockResolvedValue(cartoes);
  vi.spyOn(api, 'getWorkItems').mockResolvedValue([cartoes[0]]);
  vi.spyOn(api, 'getProject').mockResolvedValue({
    id: PROJETO, key: 'DEMO', methodology: 1, teams: [{ id: 'team-1', name: 'Produtos digitais' }],
  });
  vi.spyOn(api, 'getProjectSprints').mockResolvedValue([]);
  vi.spyOn(api, 'getTags').mockResolvedValue([]);
  vi.spyOn(api, 'getSavedFilters').mockResolvedValue([]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
  vi.spyOn(api, 'getMyActiveTimer').mockResolvedValue(null);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
  vi.spyOn(api, 'startTimer').mockResolvedValue({ id: 'timer-default', workItemId: 'item-1', startedAt: '2026-09-22T10:00:00Z' } as never);
  vi.spyOn(api, 'getBoardLeadTime').mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  notifyManager.setScheduler(callback => setTimeout(callback, 0));
  notifyManager.setNotifyFunction(callback => callback());
});

describe('confirmação D62 por quadro', () => {
  it('exige consentimento separado da descendência e envia a fotografia do impacto', async () => {
    vi.spyOn(api, 'getStageImpact').mockResolvedValue({
      stageId:'stage-1', name:'A fazer', totalItems:1, changedItems:1, openDescendants:2, snapshotToken:'snapshot-1'
    });
    const update = vi.spyOn(api, 'updateStage').mockResolvedValue(undefined);
    await renderRota('/boards/board-1');
    fireEvent.click(await screen.findByRole('button', {name:'Editar coluna A fazer'}));
    fireEvent.change(screen.getByLabelText('Classificação da coluna'), {target:{value:'4'}});
    expect(await screen.findByText(/1 tarefa\(s\) na coluna; 1 terão o estado alterado; 2 descendente/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Confirmo alterar o estado das tarefas desta coluna'));
    fireEvent.click(screen.getByRole('button', {name:'Salvar'}));
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('Aceito concluir também todos os 2 descendentes abertos, sem movê-los'));
    // O botão com loading padrão (HU-0001) espera o envio anterior terminar antes de aceitar outro clique.
    await waitFor(()=>expect(screen.getByRole('button', {name:'Salvar'})).not.toHaveAttribute('aria-busy'));
    fireEvent.click(screen.getByRole('button', {name:'Salvar'}));
    await waitFor(()=>expect(update).toHaveBeenCalledWith('stage-1', {
      name:'A fazer', category:4, confirmCategoryChange:true, confirmDescendants:true, impactToken:'snapshot-1'
    }));
  });

  it('recarrega impacto obsoleto e exige nova confirmação', async () => {
    const impact = vi.spyOn(api, 'getStageImpact')
      .mockResolvedValueOnce({stageId:'stage-1',name:'A fazer',totalItems:1,changedItems:1,openDescendants:0,snapshotToken:'old'})
      .mockResolvedValue({stageId:'stage-1',name:'A fazer',totalItems:2,changedItems:2,openDescendants:0,snapshotToken:'new'});
    vi.spyOn(api, 'updateStage').mockRejectedValue(new Error('O impacto da classificação mudou.'));
    await renderRota('/boards/board-1');
    fireEvent.click(await screen.findByRole('button', {name:'Editar coluna A fazer'}));
    fireEvent.change(screen.getByLabelText('Classificação da coluna'), {target:{value:'4'}});
    fireEvent.click(await screen.findByLabelText('Confirmo alterar o estado das tarefas desta coluna'));
    fireEvent.click(screen.getByRole('button', {name:'Salvar'}));
    await waitFor(()=>expect(impact).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText('Confirmo alterar o estado das tarefas desta coluna')).not.toBeChecked();
    expect(await screen.findByText(/2 tarefa\(s\) na coluna/)).toBeInTheDocument();
  });
});

describe('Kanban do projeto abre direto', () => {
  it('mantém a alternância Backlog ↔ Quadro, que vinha da tela removida', async () => {
    await renderRota(`/projects/${PROJETO}/boards`);

    const alternar = await screen.findByRole('navigation', { name: 'Alternar visão do projeto' });
    expect(alternar).toBeInTheDocument();
    // Sem isto não haveria caminho de volta ao backlog dentro da barra de contexto.
    expect(await screen.findByRole('link', { name: 'Backlog' })).toHaveAttribute(
      'href', `/projects/${PROJETO}/backlog`);
  });

  it('carrega o fluxo e os cartões do projeto sem ninguém escolher quadro', async () => {
    await renderRota(`/projects/${PROJETO}/boards`);

    // Era isto que a tela intermediária exigia: escolher um quadro antes de ver qualquer coisa.
    await waitFor(() => expect(api.getBoardStages).toHaveBeenCalledWith('board-1'));
    await waitFor(() => expect(api.getWorkItems).toHaveBeenCalledWith('board-1'));
    expect(await screen.findByText('A fazer')).toBeInTheDocument();
  });

  it('mostra erro ao carregar quadros e permite tentar novamente sem dados incorretos', async () => {
    const getBoards = vi.mocked(api.getBoards);
    getBoards.mockReset();
    getBoards.mockRejectedValueOnce(new Error('Falha temporária ao carregar quadros')).mockResolvedValueOnce(quadros);
    await renderRota(`/projects/${PROJETO}/boards`);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar os quadros disponíveis');
    expect(screen.queryByText('Planejamento')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar carregar os quadros novamente' }));
    await waitFor(() => expect(getBoards).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Planejamento')).toBeInTheDocument();
  });

  it('mostra somente cartões do quadro selecionado do projeto', async () => {
    await renderRota(`/projects/${PROJETO}/boards`);

    // O título do cartão é renderizado em dois nós ("#1 · " e o título), então a âncora
    // estável é o rótulo acessível da caixa de seleção do cartão.
    expect(await screen.findByRole('checkbox',
      { name: 'Selecionar #1 Cartão do quadro um' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox',
      { name: 'Selecionar #2 Cartão do quadro dois' })).not.toBeInTheDocument();
  });

  it('no modo quadro segue buscando por quadro, sem alargar o escopo', async () => {
    await renderRota('/boards/board-1');

    await waitFor(() => expect(api.getWorkItems).toHaveBeenCalledWith('board-1'));
    expect(api.getWorkItemsByProject).not.toHaveBeenCalled();
  });

  it('permite criar quadro com equipe, capacidade que vinha da tela removida', async () => {
    const createBoard = vi.spyOn(api, 'createBoard').mockResolvedValue('board-novo');
    await renderRota(`/projects/${PROJETO}/boards`);

    await screen.findByText('A fazer');
    fireEvent.click(await screen.findByRole('button', { name: /Novo quadro/i }));

    fireEvent.change(await screen.findByRole('textbox', { name: 'Nome do quadro' }),
      { target: { value: 'Atendimento digital' } });
    fireEvent.change(await screen.findByRole('combobox', { name: 'Equipe do quadro' }),
      { target: { value: 'team-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar' }));

    await waitFor(() => expect(createBoard).toHaveBeenCalledWith(
      'Atendimento digital', PROJETO, 'team-1', undefined));
  });

  it('cria coluna sem seletor ambíguo e usa a classificação operacional padrão', async () => {
    const createStage = vi.spyOn(api, 'createStage').mockResolvedValue(undefined);
    await renderRota('/boards/board-1');

    fireEvent.click(await screen.findByRole('button', { name: 'Nova Coluna' }));

    expect(await screen.findByRole('heading', { name: 'Criar Nova Coluna' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Classificação da coluna' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Nome da Coluna'), {
      target: { value: 'Validação externa' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));

    await waitFor(() => expect(createStage).toHaveBeenCalledWith(
      PROJETO,
      'Validação externa',
      2100,
      { category: 3, boardId: 'board-1' },
    ));
  });

  it('permite editar o nome e classificação da coluna pelo botão de editar no cabeçalho', async () => {
    const updateStage = vi.spyOn(api, 'updateStage').mockResolvedValue(undefined);
    await renderRota(`/projects/${PROJETO}/boards`);

    await screen.findByText('A fazer');
    const columnSort = screen.getByRole('combobox', { name: 'Ordenar cartões da coluna A fazer' });
    expect(columnSort.closest('label')).toHaveTextContent('Ordenar');
    const editBtn = await screen.findByRole('button', { name: 'Editar coluna A fazer' });
    fireEvent.click(editBtn);

    expect(await screen.findByText('Editar Coluna')).toBeInTheDocument();
    const input = screen.getByPlaceholderText('Nome da Coluna');
    expect(input).toHaveValue('A fazer');
    const actions = screen.getByRole('group', { name: 'Ações da coluna' });
    expect(within(actions).getByRole('button', { name: 'Excluir coluna' })).toBeVisible();
    expect(within(actions).getByRole('button', { name: 'Cancelar' })).toBeVisible();
    expect(within(actions).getByRole('button', { name: 'Salvar' })).toBeVisible();

    fireEvent.change(input, { target: { value: 'Ideias Novas' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(updateStage).toHaveBeenCalledWith(
      'stage-1',
      expect.objectContaining({ name: 'Ideias Novas' })
    ));
  });

  it('explica o impacto e exige confirmação antes de excluir uma coluna', async () => {
    const removeStage = vi.spyOn(api, 'deleteStage').mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await renderRota('/boards/board-1');

    fireEvent.click(await screen.findByRole('button', { name: 'Excluir coluna A fazer' }));
    expect(screen.getByRole('heading', { name: 'Editar Coluna' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Excluir coluna$/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^Excluir coluna$/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha para qual coluna transferir 1 tarefa(s)');
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Ao excluir, transferir tarefas para'), { target: { value: 'stage-2' } });
    // O botão com loading padrão (HU-0001) espera a tentativa anterior terminar antes de aceitar outro clique.
    const excluir = screen.getByRole('button', { name: /^Excluir coluna$/ });
    await waitFor(() => expect(excluir).not.toHaveAttribute('aria-busy'));
    fireEvent.click(excluir);

    expect(confirm).toHaveBeenCalledWith('Excluir a coluna "A fazer"? 1 tarefa(s) serão transferidas para "Concluído".');
    expect(removeStage).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    await waitFor(() => expect(excluir).not.toHaveAttribute('aria-busy'));
    fireEvent.click(excluir);
    await waitFor(() => expect(removeStage).toHaveBeenCalledWith('stage-1', 'stage-2'));
  });

  it('permite iniciar outro cronometro e delega o encerramento do anterior a API', async () => {
    vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue({
      id: 'timer-1', workItemId: 'item-2', startedAt: '2026-09-22T10:00:00Z',
    } as never);
    const startTimer = vi.spyOn(api, 'startTimer').mockResolvedValue({
      id: 'timer-2', workItemId: 'item-1', startedAt: '2026-09-22T10:05:00Z',
    } as never);

    await renderRota('/boards/board-1');

    await screen.findByRole('checkbox', { name: /Selecionar #1 Cart/i });
    const start = await screen.findByRole('button', { name: /Iniciar cron/i });
    fireEvent.click(start);

    await waitFor(() => expect(startTimer).toHaveBeenCalledWith('item-1'));
  });

  it('para de contar no card quando o cronômetro é parado fora do quadro', async () => {
    const running = vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue({
      id: 'timer-1', workItemId: 'item-1', startedAt: '2026-09-22T10:00:00Z',
    } as never);
    await renderRota('/boards/board-1');
    await screen.findByRole('button', { name: 'Parar cronômetro da tarefa' });

    running.mockResolvedValue(null);
    await act(async () => { window.dispatchEvent(new Event('timer-change')); });
    expect(await screen.findByRole('button', { name: 'Iniciar cronômetro da tarefa' })).toBeInTheDocument();
  });

  it('ao voltar para a aba, relê o cronômetro parado em outra aba', async () => {
    const running = vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue({
      id: 'timer-1', workItemId: 'item-1', startedAt: '2026-09-22T10:00:00Z',
    } as never);
    await renderRota('/boards/board-1');
    await screen.findByRole('button', { name: 'Parar cronômetro da tarefa' });

    running.mockResolvedValue(null);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(await screen.findByRole('button', { name: 'Iniciar cronômetro da tarefa' })).toBeInTheDocument();
  });

  it('parar um cronômetro que já estava parado corrige o card sem mostrar erro', async () => {
    const running = vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue({
      id: 'timer-1', workItemId: 'item-1', startedAt: '2026-09-22T10:00:00Z',
    } as never);
    const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const stop = vi.spyOn(api, 'stopTimer').mockRejectedValue(new Error('Não existe timer em andamento.'));
    await renderRota('/boards/board-1');
    const parar = await screen.findByRole('button', { name: 'Parar cronômetro da tarefa' });

    running.mockResolvedValue(null);
    fireEvent.click(parar);
    expect(await screen.findByRole('button', { name: 'Iniciar cronômetro da tarefa' })).toBeInTheDocument();
    expect(stop).toHaveBeenCalledWith('item-1');
    expect(alerta).not.toHaveBeenCalled();
  });

  it('diminui as horas do dia em Meu Tempo e recarrega os totais', async () => {
    const startedAt = new Date('2026-10-16T09:00:00').toISOString();
    vi.spyOn(api, 'getMyWeeklyTime').mockResolvedValue({
      weekStart: '2026-10-12', days: [{ date: '2026-10-16', totalSeconds: 21600, totalHours: 6 }],
    } as never);
    vi.spyOn(api, 'getJustifications').mockResolvedValue([]);
    const daily = vi.spyOn(api, 'getDailyByTask').mockResolvedValue([{
      workItemId: 'item-1', title: 'Estudo', seconds: 21600,
      entries: [{ id: 'entry-1', startedAt, endedAt: new Date('2026-10-16T15:00:00').toISOString(), durationSeconds: 21600 }],
    }]);
    const update = vi.spyOn(api, 'updateTimeEntry').mockResolvedValue(undefined);
    await renderRota('/boards/board-1');

    fireEvent.click(await screen.findByRole('button', { name: 'Meu Tempo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Alterar apontamento/ }));
    fireEvent.change(screen.getByLabelText('Novo fim'), { target: { value: '2026-10-16T10:00' } });
    const reads = daily.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Salvar apontamento' }));

    await waitFor(() => expect(update).toHaveBeenCalledWith('entry-1', {
      startedAt, endedAt: new Date('2026-10-16T10:00').toISOString(), note: undefined,
    }));
    await waitFor(() => expect(daily.mock.calls.length).toBeGreaterThan(reads));
  });
});

it.each([1,2,3,4])('mantém estimativa do cartão para valor interno %s',async methodology=>{
 localStorage.clear();
 vi.mocked(api.getProject).mockResolvedValue({id:PROJETO,key:'DEMO',methodology,teams:[]});
 vi.mocked(api.getWorkItems).mockResolvedValue([{...cartoes[0],points:8}]);
 await renderRota('/boards/board-1');
 expect(await screen.findByText('8 pts',{exact:true})).toBeInTheDocument();
});

const columnIds = () => Array.from(document.querySelectorAll<HTMLElement>('[data-stage-id]')).map(element => element.dataset.stageId);
function pointColumn(fromId: string, toId: string, cancel = false, delivery: 'normal' | 'stale' | 'up-only' = 'normal') {
  const source = document.querySelector<HTMLElement>(`[data-stage-drag-handle="${fromId}"]`);
  const target = document.querySelector<HTMLElement>(`[data-stage-id="${toId}"]`);
  expect(source).not.toBeNull(); expect(target).not.toBeNull();
  const original = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  class TestPointerEvent extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; }
  }
  vi.stubGlobal('PointerEvent', TestPointerEvent);
  let releasing = false;
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => delivery === 'stale' && !releasing ? source : target });
  Object.defineProperty(source!, 'setPointerCapture', { configurable: true, value: vi.fn() });
  Object.defineProperty(source!, 'releasePointerCapture', { configurable: true, value: vi.fn() });
  try {
    fireEvent.pointerDown(source!, { pointerId: 7, button: 0, clientX: 20, clientY: 20 });
    if (delivery !== 'up-only') fireEvent.pointerMove(source!, { pointerId: 7, button: 0, clientX: delivery === 'stale' ? 30 : 120, clientY: 20 });
    if (cancel) fireEvent.pointerCancel(source!, { pointerId: 7 });
    releasing = true;
    fireEvent.pointerUp(source!, { pointerId: 7, button: 0, clientX: 120, clientY: 20 });
  } finally {
    if (original) Object.defineProperty(document, 'elementFromPoint', original);
    else Reflect.deleteProperty(document, 'elementFromPoint');
    vi.unstubAllGlobals();
  }
}

describe('arraste de colunas', () => {
  it.each(['stale', 'up-only'] as const)('usa o ponto de soltura quando movimentos chegam incompletos: %s', async delivery => {
    const reordered = vi.spyOn(api, 'reorderStages').mockResolvedValue(undefined);
    await renderRota('/boards/board-1');
    pointColumn('stage-1', 'stage-2', false, delivery);
    await waitFor(() => expect(reordered).toHaveBeenCalledWith('board-1', ['stage-2', 'stage-1']));
    expect(columnIds()).toEqual(['stage-2', 'stage-1']);
  });

  it('persiste a ordem otimista e impede outro arraste durante o pedido', async () => {
    let finish!: () => void;
    const reordered = vi.spyOn(api, 'reorderStages').mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    await renderRota('/boards/board-1');
    pointColumn('stage-1', 'stage-2');
    expect(reordered).toHaveBeenCalledWith('board-1', ['stage-2', 'stage-1']);
    expect(columnIds()).toEqual(['stage-2', 'stage-1']);
    expect(screen.getByRole('button', { name: 'Nova Coluna' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mover coluna A fazer para a esquerda' })).toBeDisabled();
    pointColumn('stage-2', 'stage-1');
    expect(reordered).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Nova Coluna' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mover coluna A fazer para a esquerda' })).not.toBeDisabled();
  });

  it('restaura a ordem confirmada quando o servidor recusa o arraste', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(api, 'reorderStages').mockRejectedValue(new Error('Ordem recusada pelo servidor'));
    await renderRota('/boards/board-1');
    pointColumn('stage-1', 'stage-2');
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Ordem recusada pelo servidor'));
    expect(columnIds()).toEqual(['stage-1', 'stage-2']);
    expect(screen.getByRole('button', { name: 'Mover coluna A fazer para a direita' })).not.toBeDisabled();
  });

  it('cancela o gesto sem persistir ou mover cartões', async () => {
    const reordered = vi.spyOn(api, 'reorderStages').mockResolvedValue(undefined);
    await renderRota('/boards/board-1');
    const card = await screen.findByRole('heading', {name:/Cartão do quadro um/});
    pointColumn('stage-1', 'stage-2', true);
    expect(reordered).not.toHaveBeenCalled();
    expect(columnIds()).toEqual(['stage-1', 'stage-2']);
    expect(card.closest('[data-stage-id]')).toHaveAttribute('data-stage-id', 'stage-1');
  });

  it('não restaura colunas antigas quando o quadro muda antes da resposta', async () => {
    let refuse!: (error: Error) => void;
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(api, 'reorderStages').mockImplementation(() => new Promise<void>((_resolve, reject) => { refuse = reject; }));
    vi.mocked(api.getBoardStages).mockImplementation(async boardId => boardId === 'board-2'
      ? [{id:'stage-9',name:'Outro fluxo',position:1000,category:1}]
      : etapas);
    await renderRota('/boards/board-1');
    pointColumn('stage-1', 'stage-2');
    const selector = screen.getByRole('option', {name:'Planejamento'}).closest('select')!;
    fireEvent.change(selector, {target:{value:'board-2'}});
    await screen.findByRole('heading', {name:/Outro fluxo/});
    await act(async () => refuse(new Error('Pedido anterior recusado')));
    expect(columnIds()).toEqual(['stage-9']);
  });

  it('preserva o botão acessível para reordenar sem arraste', async () => {
    const reordered = vi.spyOn(api, 'reorderStages').mockResolvedValue(undefined);
    await renderRota('/boards/board-1');
    fireEvent.click(screen.getByRole('button', { name: 'Mover coluna A fazer para a direita' }));
    await waitFor(() => expect(reordered).toHaveBeenCalledWith('board-1', ['stage-2', 'stage-1']));
    expect(columnIds()).toEqual(['stage-2', 'stage-1']);
  });
});

describe('selos de Git no cartão (HU-0002, T-0005)', () => {
  const comGit = {
    ...cartoes[0],
    git: { repoName: 'canais-mobile', repoFullName: 'detranse/canais-mobile', branch: 'feat/login', branchState: 'local',
      prNumber: 7, prState: 'open', prUrl: 'https://github.com/detranse/canais-mobile/pull/7' },
  };

  it('mostra repositório, branch e PR, e a opção "Git" desligada esconde os selos (CA-14)', async () => {
    vi.mocked(api.getWorkItems).mockResolvedValue([comGit, cartoes[1]]);
    await renderRota('/boards/board-1');
    const card = (await screen.findByRole('heading', { name: /Cartão do quadro um/ })).closest('[data-stage-id]') as HTMLElement;
    const git = await within(document.body).findByRole('list', { name: 'Git' });
    expect(within(git).getByTitle('detranse/canais-mobile')).toHaveTextContent('canais-mobile');
    expect(within(git).getByTitle('feat/login (não enviada)')).toBeInTheDocument();
    expect(within(git).getByTitle('PR #7: aberto')).toBeInTheDocument();
    expect(card).toBeTruthy();
    // Cartão sem vínculo não ganha selos.
    expect(screen.getAllByRole('list', { name: 'Git' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }));
    const opcao = await screen.findByRole('checkbox', { name: 'Git' });
    expect(opcao).toBeChecked();
    fireEvent.click(opcao);
    expect(screen.queryByRole('list', { name: 'Git' })).not.toBeInTheDocument();
    fireEvent.click(opcao);
    expect(screen.getByRole('list', { name: 'Git' })).toBeInTheDocument();
  });
});
