import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '../../pages/Projects';
import { api } from '../../services/api';
import { theme } from '../../styles/theme';
import type { BacklogItem, Sprint } from '../../types/scrum';
import { BacklogPlanner } from './BacklogPlanner';

const project: ProjectSummary = {
  id: 'project-1',
  key: 'PRD',
  name: 'Produto',
  ownerId: 'user-1',
  methodology: 2,
  boards: [],
  teams: [],
  members: [{ userId: 'user-1', role: 5 }],
};

const sprint: Sprint = {
  id: 'sprint-1',
  teamId: 'team-1',
  teamName: 'Time Produto',
  name: 'Sprint 12',
  goal: 'Publicar o fluxo principal',
  startDate: '2026-07-01',
  endDate: '2026-07-14',
  status: 2,
  itemCount: 0,
  completedItemCount: 0,
  storyPoints: 0,
  completedStoryPoints: 0,
  capacities: [],
};

const items: BacklogItem[] = [
  { id: 'story-1', number: 11, boardId: 'board', boardName: 'Produto', kind: 3, title: 'Abrir solicitação', priority: 2, rank: 1 },
];

function renderPlanner(methodology = project.methodology) {
  const displayProject = { ...project, methodology };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <MemoryRouter>
          <BacklogPlanner project={displayProject} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, 'getProjectBacklog').mockResolvedValue(items);
  vi.spyOn(api, 'getProjectSprints').mockResolvedValue([sprint]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const secaoSprint = () => screen.findByRole('region', { name: 'Sprint 12' });
const secaoBacklog = () => screen.findByRole('region', { name: 'Product backlog' });

describe('lista única do planejamento', () => {
  it('mostra a sprint em cima e o product backlog embaixo, com um só cabeçalho de colunas', async () => {
    vi.mocked(api.getProjectBacklog).mockResolvedValue([
      ...items,
      { ...items[0], id: 'story-2', number: 12, title: 'Publicar versão', sprintId: 'sprint-1' },
    ]);
    renderPlanner();

    const sprintSection = await secaoSprint();
    const backlogSection = await secaoBacklog();
    expect(await within(sprintSection).findByRole('textbox', { name: 'Título de Publicar versão' })).toBeInTheDocument();
    expect(within(backlogSection).getByRole('textbox', { name: 'Título de Abrir solicitação' })).toBeInTheDocument();
    expect(sprintSection.compareDocumentPosition(backlogSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText('Relações')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Ampliar backlog' })).not.toBeInTheDocument();
  });

  it('recolhe a sprint, guarda a preferência e expande de novo', async () => {
    vi.mocked(api.getProjectBacklog).mockResolvedValue([{ ...items[0], sprintId: 'sprint-1' }]);
    renderPlanner();
    expect(await screen.findByRole('textbox', { name: 'Título de Abrir solicitação' })).toBeInTheDocument();

    const recolher = screen.getByRole('button', { name: 'Recolher sprint' });
    expect(recolher).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(recolher);

    expect(screen.queryByRole('textbox', { name: 'Título de Abrir solicitação' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sprint 12' })).toBeInTheDocument();
    expect(await secaoBacklog()).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem('prisma_workspace_backlog_amplo')).toBe('true'));

    cleanup();
    renderPlanner();
    const expandir = await screen.findByRole('button', { name: 'Expandir sprint' });
    expect(expandir).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(expandir);
    expect(await screen.findByRole('textbox', { name: 'Título de Abrir solicitação' })).toBeInTheDocument();
  });

  it('com a sprint recolhida, a seleção ainda move os itens para ela', async () => {
    localStorage.setItem('prisma_workspace_backlog_amplo', 'true');
    const plan = vi.spyOn(api, 'planSprint').mockResolvedValue(undefined);
    renderPlanner();

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar Abrir solicitação' }));
    expect(await screen.findByRole('combobox', { name: 'Sprint para ação em massa' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mover para sprint' }));
    await waitFor(() => expect(plan).toHaveBeenCalledWith('project-1', 'sprint-1', ['story-1']));
  });

  it('não usa sprint encerrada como seção de planejamento', async () => {
    vi.mocked(api.getProjectSprints).mockResolvedValue([{ ...sprint, status: 3 }]);
    renderPlanner();

    expect(await screen.findByRole('region', { name: 'Sprint' })).toBeInTheDocument();
    expect(await screen.findByText('Crie uma sprint na aba Sprints para planejar os itens do backlog.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Sprint de planejamento' })).not.toBeInTheDocument();
  });
});

describe('faixa de filtros recolhida', () => {
  it('abre recolhida: nenhum campo de filtro visível', async () => {
    renderPlanner();

    const alternar = await screen.findByRole('button', { name: /Filtros/ });
    expect(alternar).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('combobox', { name: /Agrupar por|Mostrar tarefas arquivadas/ })).not.toBeInTheDocument();
  });

  it('mostra os campos ao abrir e guarda a preferência', async () => {
    renderPlanner();

    fireEvent.click(await screen.findByRole('button', { name: /Filtros/ }));

    expect(await screen.findByRole('combobox', { name: 'Mostrar tarefas arquivadas' })).toBeInTheDocument();
    await waitFor(() =>
      expect(localStorage.getItem('prisma_workspace_backlog_filtros_abertos')).toBe('true'));

    cleanup();
    renderPlanner();
    expect(await screen.findByRole('combobox', { name: 'Mostrar tarefas arquivadas' })).toBeInTheDocument();
  });

  it('recolhida, um filtro ativo continua visível e limpável', async () => {
    localStorage.setItem('prisma_workspace_backlog_filtros_abertos', 'true');
    renderPlanner();

    // Liga um filtro com a faixa aberta e depois recolhe.
    fireEvent.change(await screen.findByRole('combobox', { name: 'Mostrar tarefas arquivadas' }),
      { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }));

    // Filtro ligado nunca pode ficar escondido: some o campo, fica o aviso e o limpar.
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: 'Mostrar tarefas arquivadas' })).not.toBeInTheDocument());
    expect(screen.getByText(/1 ativo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Limpar filtros' })).toBeInTheDocument();
  });
});

// A estimativa permanece disponível sem tornar o valor técnico uma regra visual.
it.each([1, 2, 3, 4])('mantém pontos no backlog para valor interno %s', async methodology => {
 renderPlanner(methodology);
 expect(await screen.findByRole('spinbutton', {name: 'Story points de Abrir solicitação'})).toBeInTheDocument();
});
