import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'styled-components';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fullProjectAccess } from '../features/access/useAccess';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import type { WorkItemDetails } from '../types/scrum';
import { TaskDetailDrawer } from './TaskDetailDrawer';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('TaskDetailDrawer', () => {
  it('abre o detalhe sem retirar o usuário da visão atual', () => {
    const onOpenChange = vi.fn();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <TaskDetailDrawer
            projectKey="TESTE"
            item={{ id: 'item-1234', boardId: 'board', boardName: 'Produto', kind: 3, title: 'Validar jornada', priority: 1, rank: 1 }}
            onOpenChange={onOpenChange}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Validar jornada' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar modal' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('restaura o valor anterior quando uma edição otimista falha', async () => {
    const details: WorkItemDetails = {
      id: 'item-1234', number: 42, projectId: 'project-1', reference: 'TESTE-42', boardId: 'board', boardName: 'Produto',
      stageId: 'stage-1', stageName: 'Desenvolvimento', workflowStatusId: 'status-1', workflowStatusName: 'Em andamento',
      completedAt: '2026-07-20T11:00:00Z',
      kind: 5, origin: 1, title: 'Título original', priority: 1, participants: [],
      createdAt: '2026-07-20T10:00:00Z', updatedAt: '2026-07-20T10:00:00Z',
      realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [],
      attachmentsCount: 0, commentsCount: 0, followerIds: [], isFollowing: false,
      links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getProjectAccess').mockResolvedValue(fullProjectAccess);
    vi.spyOn(api, 'getToken').mockReturnValue('jwt');
    vi.spyOn(api, 'getWorkItemDetails').mockResolvedValue(details);
    vi.spyOn(api, 'getBoardStages').mockResolvedValue([{
      id: 'stage-1', name: 'Desenvolvimento', workflowStatusId: 'status-1', statusName: 'Em andamento',
    }]);
    vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getAttachments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]);
    vi.spyOn(api, 'getTags').mockResolvedValue([]);
    vi.spyOn(api, 'getChecklist').mockResolvedValue([]);
    vi.spyOn(api, 'getComments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    vi.spyOn(api, 'updateWorkItem').mockRejectedValue(new Error('Falha simulada'));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}><MemoryRouter>
          <TaskDetailDrawer
            projectKey="TESTE"
            item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: details.kind, title: details.title, priority: details.priority, rank: 1 }}
            onOpenChange={vi.fn()}
          />
        </MemoryRouter></ThemeProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('#42', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('TESTE-42', { exact: true })).not.toBeInTheDocument();
    expect(details.reference).toBe('TESTE-42');
    expect(screen.getByLabelText('Coluna atual')).toHaveTextContent('Desenvolvimento');
    expect(screen.getByLabelText('Coluna atual')).not.toHaveTextContent('Em andamento');
    fireEvent.click(screen.getByRole('button', { name: 'Editar título' }));
    const title = screen.getByRole('textbox', { name: 'Editar título' });
    fireEvent.change(title, { target: { value: 'Título otimista' } });
    expect(title).toHaveValue('Título otimista');
    fireEvent.blur(title);

    await screen.findByText('Falha ao salvar');
    const alert = (await screen.findByText('Falha simulada')).closest('[role="alert"]') as HTMLElement;
    expect(alert).toHaveTextContent('Falha simulada');
    expect(alert.previousElementSibling?.tagName).toBe('HEADER');
    expect(await screen.findByRole('heading', { name: 'Título original' })).toBeInTheDocument();
  });

  it.each([1, 2, 3, 4])('usa seis abas e mantém pontos para valor interno %s', async (methodology) => {
    const details: WorkItemDetails = {
      id: 'kanban-item', number: 9, reference: 'KAN-9', projectId: 'project-1', projectKey: 'KAN',
      boardId: 'board', boardName: 'Operação', kind: 5, origin: 1, title: 'Atender demanda', priority: 1, responsibleId: 'revoked-user', responsibleName: 'Pessoa revogada',
      participants: [], createdAt: '2026-08-20T10:00:00Z', updatedAt: '2026-08-20T10:00:00Z',
      realizedHours: 0, points: 8, tags: [], isArchived: false, checklist: [], subtasks: [],
      attachmentsCount: 0, commentsCount: 0, followerIds: [], isFollowing: false,
      links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt');
    vi.spyOn(api, 'getWorkItemDetails').mockResolvedValue(details);
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology, teams: [] });
    vi.spyOn(api, 'getBoards').mockResolvedValue([
      { id:'board', name:'Operação', projectId:'project-1' },
      { id:'board-2', name:'Entrega', projectId:'project-1' },
    ]);
    vi.spyOn(api, 'getBoardStages').mockResolvedValue([]);
    vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getAttachments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]);
    vi.spyOn(api, 'getTags').mockResolvedValue([]);
    vi.spyOn(api, 'getComments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}>
      <TaskDetailDrawer projectKey="KAN" item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: 5, title: details.title, priority: 1, rank: 1 }} onOpenChange={vi.fn()} />
    </ThemeProvider></QueryClientProvider></MemoryRouter>);

    await screen.findByRole('combobox', { name: 'Tipo' });
    await waitFor(() => expect(api.getProject).toHaveBeenCalled());
    expect(await screen.findByRole('spinbutton', { name: 'Story points' })).toHaveValue(8);
    const responsible = screen.getByRole('combobox', { name: 'Responsável principal' });
    expect(responsible).toHaveValue('revoked-user');
    expect(screen.getByRole('option', { name: 'Pessoa revogada (sem acesso atual)' })).toBeDisabled();
    fireEvent.click(screen.getByText('Transferir tarefa', { selector:'strong' }));
    expect(screen.getByLabelText('Rota da transferência')).toHaveTextContent('Operação');
    expect(screen.getByRole('combobox', { name:'Coluna de destino' })).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name:'Quadro de destino' }), { target:{ value:'board-2' } });
    expect(screen.getByLabelText('Rota da transferência')).toHaveTextContent('Entrega');
    await waitFor(()=>expect(screen.getByRole('combobox', { name:'Coluna de destino' })).not.toBeDisabled());
    for (const tab of ['Descrição', 'Comentários', 'Subtarefas', 'Anexos', 'Histórico', 'Linha do tempo']) {
      expect(screen.getByRole('button', { name: tab })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Comentários' }));
    expect(await screen.findByRole('heading', { name: 'Comentários internos' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Tipo' })).not.toBeInTheDocument();
  });

  it('mostra o loading padrão em "Duplicar" e não duplica duas vezes (HU-0001)', async () => {
    const details: WorkItemDetails = {
      id: 'dup-item', number: 7, reference: 'KAN-7', projectId: 'project-1', projectKey: 'KAN',
      boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Tarefa a duplicar', priority: 1,
      participants: [], createdAt: '2026-09-21T10:00:00Z', updatedAt: '2026-09-21T10:00:00Z',
      realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [], attachmentsCount: 0,
      commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt');
    vi.spyOn(api, 'getWorkItemDetails').mockResolvedValue(details);
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] });
    vi.spyOn(api, 'getBoardStages').mockResolvedValue([]);
    vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getAttachments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]);
    vi.spyOn(api, 'getTags').mockResolvedValue([]);
    vi.spyOn(api, 'getComments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    let finish!: () => void;
    const duplicate = vi.spyOn(api, 'duplicateWorkItem').mockImplementation(() => new Promise(resolve => { finish = () => resolve(undefined as never); }) as never);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}>
      <TaskDetailDrawer projectKey="KAN" item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: 5, title: details.title, priority: 1, rank: 1 }} onOpenChange={vi.fn()} />
    </ThemeProvider></QueryClientProvider></MemoryRouter>);

    const button = await screen.findByRole('button', { name: 'Duplicar' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button.querySelector('[data-action-spinner]')).toHaveAttribute('aria-hidden', 'true');
    expect(button).toHaveTextContent('Duplicar');
    await waitFor(() => expect(duplicate).toHaveBeenCalledTimes(1));
    fireEvent.click(button);
    expect(duplicate).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'));
    expect(button.querySelector('[data-action-spinner]')).toBeNull();
  });

  it('adiciona vários responsáveis sem substituir os já alocados', async () => {
    const people = [
      { id: 'ana', displayName: 'Ana Silva' },
      { id: 'bruno', displayName: 'Bruno Lima' },
      { id: 'carla', displayName: 'Carla Souza' },
    ];
    const participants = [{ userId: 'ana', displayName: 'Ana Silva' }];
    const details: WorkItemDetails = {
      id: 'multi-item', number: 12, reference: 'KAN-12', projectId: 'project-1', projectKey: 'KAN',
      boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Entrega compartilhada', priority: 1,
      responsibleId: 'ana', participants, createdAt: '2026-09-21T10:00:00Z', updatedAt: '2026-09-21T10:00:00Z',
      realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [], attachmentsCount: 0,
      commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt');
    vi.spyOn(api, 'getWorkItemDetails').mockImplementation(async () => ({ ...details, participants: [...participants] }));
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] });
    vi.spyOn(api, 'getBoardStages').mockResolvedValue([]);
    vi.spyOn(api, 'getAssignableUsers').mockResolvedValue(people);
    vi.spyOn(api, 'getAttachments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]);
    vi.spyOn(api, 'getTags').mockResolvedValue([]);
    vi.spyOn(api, 'getComments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    const assignUser = vi.spyOn(api, 'assignUser').mockImplementation(async (_workItemId, userId) => {
      const person = people.find(candidate => candidate.id === userId)!;
      participants.push({ userId: person.id, displayName: person.displayName });
      return undefined;
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}>
      <TaskDetailDrawer projectKey="KAN" item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: 5, title: details.title, priority: 1, rank: 1 }} onOpenChange={vi.fn()} />
    </ThemeProvider></QueryClientProvider></MemoryRouter>);

    await screen.findByText('Ana Silva', { selector: 'span' });
    const picker = screen.getByRole('combobox', { name: 'Novo responsável' });
    fireEvent.change(picker, { target: { value: 'bruno' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Adicionar responsável' }));
    await waitFor(() => expect(assignUser).toHaveBeenCalledWith('multi-item', 'bruno'));
    expect(await screen.findByRole('button', { name: 'Remover responsável Bruno Lima' })).toBeInTheDocument();
    expect(screen.getByText('Responsável adicionado.', { exact: true })).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'Novo responsável' }), { target: { value: 'carla' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Adicionar responsável' }));
    await waitFor(() => expect(assignUser).toHaveBeenCalledWith('multi-item', 'carla'));
    expect(await screen.findByRole('button', { name: 'Remover responsável Carla Souza' })).toBeInTheDocument();
    expect(screen.getByText('Ana Silva', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('3 responsáveis')).toBeInTheDocument();
  });

  it('adiciona vários responsáveis pelo chip do cabeçalho sem fechar o popover', async () => {
    const people = [
      { id: 'ana', displayName: 'Ana Silva' },
      { id: 'bruno', displayName: 'Bruno Lima' },
      { id: 'carla', displayName: 'Carla Souza' },
    ];
    const participants = [{ userId: 'ana', displayName: 'Ana Silva' }];
    const details: WorkItemDetails = {
      id: 'header-item', number: 13, reference: 'KAN-13', projectId: 'project-1', projectKey: 'KAN',
      boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Entrega pelo cabeçalho', priority: 1,
      responsibleId: 'ana', participants, createdAt: '2026-09-21T10:00:00Z', updatedAt: '2026-09-21T10:00:00Z',
      realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [], attachmentsCount: 0,
      commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt');
    vi.spyOn(api, 'getWorkItemDetails').mockImplementation(async () => ({ ...details, participants: [...participants] }));
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] });
    vi.spyOn(api, 'getBoardStages').mockResolvedValue([]);
    vi.spyOn(api, 'getAssignableUsers').mockResolvedValue(people);
    vi.spyOn(api, 'getAttachments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]);
    vi.spyOn(api, 'getTags').mockResolvedValue([]);
    vi.spyOn(api, 'getComments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    const assignUser = vi.spyOn(api, 'assignUser').mockImplementation(async (_workItemId, userId) => {
      const person = people.find(candidate => candidate.id === userId)!;
      participants.push({ userId: person.id, displayName: person.displayName });
      return undefined;
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}>
      <TaskDetailDrawer projectKey="KAN" item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: 5, title: details.title, priority: 1, rank: 1 }} onOpenChange={vi.fn()} />
    </ThemeProvider></QueryClientProvider></MemoryRouter>);

    await screen.findByText('1 responsável');
    fireEvent.click(screen.getByRole('button', { name: /1 responsável/ }));
    const popover = await screen.findByRole('dialog', { name: 'Gerenciar responsáveis' });
    expect(popover).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar Bruno Lima como responsável' }));
    await waitFor(() => expect(assignUser).toHaveBeenCalledWith('header-item', 'bruno'));
    expect(await screen.findByText('2 responsáveis')).toBeInTheDocument();
    // popover continua aberto para a proxima adicao
    expect(screen.getByRole('dialog', { name: 'Gerenciar responsáveis' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar Bruno Lima como responsável' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Carla Souza como responsável' }));
    await waitFor(() => expect(assignUser).toHaveBeenCalledWith('header-item', 'carla'));
    expect(await screen.findByText('3 responsáveis')).toBeInTheDocument();
    expect(screen.getByText('Todas as pessoas já estão alocadas.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remover Carla Souza dos responsáveis' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover Ana Silva dos responsáveis' })).not.toBeInTheDocument();
  });

  it('edita o título com duplo clique e salva com Enter', async () => {
    const details: WorkItemDetails = {
      id: 'title-item', number: 7, reference: 'KAN-7', projectId: 'project-1', projectKey: 'KAN',
      boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Título antigo', priority: 1,
      participants: [], createdAt: '2026-09-21T10:00:00Z', updatedAt: '2026-09-21T10:00:00Z',
      realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [], attachmentsCount: 0,
      commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt');
    // o servidor simulado persiste o titulo para o refetch pos-salvamento refletir a edicao
    const server = { ...details };
    vi.spyOn(api, 'getWorkItemDetails').mockImplementation(async () => ({ ...server }));
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] });
    vi.spyOn(api, 'getBoardStages').mockResolvedValue([]);
    vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getAttachments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]);
    vi.spyOn(api, 'getTags').mockResolvedValue([]);
    vi.spyOn(api, 'getComments').mockResolvedValue([]);
    vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    const updateWorkItem = vi.spyOn(api, 'updateWorkItem').mockImplementation(async (_id, payload) => { server.title = payload.title; return undefined; });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}>
      <TaskDetailDrawer projectKey="KAN" item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: 5, title: details.title, priority: 1, rank: 1 }} onOpenChange={vi.fn()} />
    </ThemeProvider></QueryClientProvider></MemoryRouter>);

    const heading = await screen.findByRole('heading', { name: 'Título antigo' });
    expect(screen.queryByRole('textbox', { name: 'Editar título' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Prioridade' })).toBeEnabled());
    fireEvent.doubleClick(heading);

    const input = screen.getByRole('textbox', { name: 'Editar título' });
    expect(input).toHaveValue('Título antigo');
    fireEvent.change(input, { target: { value: '  Título novo  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(updateWorkItem).toHaveBeenCalledWith('title-item', expect.objectContaining({ title: 'Título novo' })));
    expect(screen.queryByRole('textbox', { name: 'Editar título' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Título novo' })).toBeInTheDocument();
  });

  it('altera a sprint pelo detalhe usando o planejamento validado da API', async () => {
    const details: WorkItemDetails = {
      id: 'sprint-item', number: 21, reference: 'KAN-21', projectId: 'project-1', projectKey: 'KAN',
      boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Planejar entrega', priority: 1,
      sprintId: 'sprint-1', sprintName: 'Sprint atual', participants: [], createdAt: '2026-09-22T10:00:00Z', updatedAt: '2026-09-22T10:00:00Z',
      realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [], attachmentsCount: 0, commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt');
    vi.spyOn(api, 'getWorkItemDetails').mockResolvedValue(details);
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] });
    vi.spyOn(api, 'getProjectSprints').mockResolvedValue([{ id: 'sprint-1', name: 'Sprint atual', status: 2 }, { id: 'sprint-2', name: 'Próxima sprint', status: 1 }]);
    vi.spyOn(api, 'getStages').mockResolvedValue([]); vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getAttachments').mockResolvedValue([]); vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]); vi.spyOn(api, 'getTags').mockResolvedValue([]);
    vi.spyOn(api, 'getComments').mockResolvedValue([]); vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    const planSprint = vi.spyOn(api, 'planSprint').mockResolvedValue(undefined);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}><TaskDetailDrawer projectKey='KAN' item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: details.kind, title: details.title, priority: details.priority, rank: 1 }} onOpenChange={vi.fn()} /></ThemeProvider></QueryClientProvider></MemoryRouter>);
    const sprintSelect = await screen.findByRole('combobox', { name: 'Sprint da tarefa' });
    fireEvent.change(sprintSelect, { target: { value: 'sprint-2' } });
    await waitFor(() => expect(planSprint).toHaveBeenCalledWith('project-1', 'sprint-2', ['sprint-item']));
  });

  it('exige responsável elegível ao criar subtarefa pelo detalhe', async () => {
    const details: WorkItemDetails = {
      id: 'parent-item', number: 22, reference: 'KAN-22', projectId: 'project-1', projectKey: 'KAN', boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Tarefa pai', responsibleId: 'person-1', priority: 1, participants: [], createdAt: '2026-09-22T10:00:00Z', updatedAt: '2026-09-22T10:00:00Z', realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [{ id: 'child-item', number: 23, title: 'Subtarefa com detalhes', isArchived: false }], attachmentsCount: 0, commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt'); vi.spyOn(api, 'getWorkItemDetails').mockResolvedValue(details);
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] }); vi.spyOn(api, 'getProjectSprints').mockResolvedValue([]);
    vi.spyOn(api, 'getStages').mockResolvedValue([]); vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([{ id: 'person-1', displayName: 'Pessoa Elegível', email: 'person@example.test' }]); vi.spyOn(api, 'getAttachments').mockResolvedValue([]); vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]); vi.spyOn(api, 'getTags').mockResolvedValue([]); vi.spyOn(api, 'getComments').mockResolvedValue([]); vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    const create = vi.spyOn(api, 'createWorkItem').mockResolvedValue('new-child');
    const onOpenSubtask = vi.fn(); const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}><TaskDetailDrawer projectKey='KAN' item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: details.kind, title: details.title, priority: details.priority, rank: 1 }} onOpenChange={vi.fn()} onOpenSubtask={onOpenSubtask} /></ThemeProvider></QueryClientProvider></MemoryRouter>);
    await screen.findByRole('combobox', { name: 'Tipo' });
    fireEvent.click(screen.getByRole('button', { name: 'Subtarefas' }));
    fireEvent.change(await screen.findByPlaceholderText('Nova subtarefa (somente título)'), { target: { value: 'Nova filha' } });
    expect(screen.getByRole('button', { name: 'Adicionar' })).toBeDisabled();
    await screen.findByRole('option', { name: 'Pessoa Elegível' });
    fireEvent.change(screen.getByLabelText('Responsável da subtarefa'), { target: { value: 'person-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Nova filha', parentId: 'parent-item', projectId: 'project-1', responsibleId: 'person-1',
    })));
    await waitFor(() => expect(onOpenSubtask).toHaveBeenCalledWith('new-child'));
  });

  it.each([
    ['somente leitura', { canManageSprint: false }, { edit: false, comment: false, create: false }],
    ['membro', { canEditTasks: true, canMoveTasks: true, canComment: true, canCreateTasks: true, canLogTime: true }, { edit: true, comment: true, create: true }],
  ])('%s vê o detalhe só com o que pode fazer', async (_name, access, expected) => {
    const details: WorkItemDetails = {
      id: 'locked-item', number: 30, reference: 'KAN-30', projectId: 'project-1', projectKey: 'KAN', boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Tarefa vista', responsibleId: 'person-1', priority: 1, participants: [{ userId: 'person-1', displayName: 'Ana' }, { userId: 'person-2', displayName: 'Bia' }], createdAt: '2026-09-22T10:00:00Z', updatedAt: '2026-09-22T10:00:00Z', realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [], attachmentsCount: 0, commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    const getProjectAccess = vi.spyOn(api, 'getProjectAccess').mockResolvedValue(access);
    vi.spyOn(api, 'getToken').mockReturnValue('jwt'); vi.spyOn(api, 'getWorkItemDetails').mockResolvedValue(details);
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] }); vi.spyOn(api, 'getProjectSprints').mockResolvedValue([]);
    vi.spyOn(api, 'getBoardStages').mockResolvedValue([]); vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]); vi.spyOn(api, 'getAttachments').mockResolvedValue([]); vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]); vi.spyOn(api, 'getTags').mockResolvedValue([]); vi.spyOn(api, 'getComments').mockResolvedValue([]); vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    vi.spyOn(api, 'getTimeEntriesByWorkItem').mockResolvedValue([]); vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}><TaskDetailDrawer projectKey='KAN' item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: details.kind, title: details.title, priority: details.priority, rank: 1 }} onOpenChange={vi.fn()} /></ThemeProvider></QueryClientProvider></MemoryRouter>);
    await waitFor(() => expect(getProjectAccess).toHaveBeenCalledWith('project-1'));
    const priority = await screen.findByRole('combobox', { name: 'Prioridade' });
    if (expected.edit) await waitFor(() => expect(priority).toBeEnabled()); else expect(priority).toBeDisabled();
    // Nem o membro atribui, planeja ou arquiva.
    expect(screen.getByRole('combobox', { name: 'Responsável principal' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Sprint da tarefa' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Novo responsável' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover responsável Bia' })).not.toBeInTheDocument();
    expect(Boolean(screen.queryByRole('button', { name: 'Duplicar' }))).toBe(expected.create);
    expect(Boolean(screen.queryByRole('button', { name: 'Iniciar cronômetro' }))).toBe(expected.edit);
    expect(screen.queryAllByText('Transferir tarefa').length > 0).toBe(expected.edit);
    fireEvent.click(screen.getByRole('button', { name: 'Comentários' }));
    await screen.findByText('Nenhum comentario ainda.');
    expect(Boolean(screen.queryByPlaceholderText(/Escreva um comentário/))).toBe(expected.comment);
    fireEvent.click(screen.getByRole('button', { name: 'Subtarefas' }));
    expect(Boolean(screen.queryByPlaceholderText('Nova subtarefa (somente título)'))).toBe(expected.create);
  });

  it('abre uma subtarefa no mesmo detalhe completo da WorkItem', async () => {
    const details: WorkItemDetails = {
      id: 'parent-item', number: 22, reference: 'KAN-22', projectId: 'project-1', projectKey: 'KAN', boardId: 'board', boardName: 'Produto', kind: 5, origin: 1, title: 'Tarefa pai', priority: 1, participants: [], createdAt: '2026-09-22T10:00:00Z', updatedAt: '2026-09-22T10:00:00Z', realizedHours: 0, tags: [], isArchived: false, checklist: [], subtasks: [{ id: 'child-item', number: 23, title: 'Subtarefa com detalhes', isArchived: false }], attachmentsCount: 0, commentsCount: 0, followerIds: [], isFollowing: false, links: [], customFields: [], version: 'v1',
    };
    vi.spyOn(api, 'getToken').mockReturnValue('jwt'); vi.spyOn(api, 'getWorkItemDetails').mockResolvedValue(details);
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', methodology: 1, teams: [] }); vi.spyOn(api, 'getProjectSprints').mockResolvedValue([]);
    vi.spyOn(api, 'getStages').mockResolvedValue([]); vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]); vi.spyOn(api, 'getAttachments').mockResolvedValue([]); vi.spyOn(api, 'getTaskTypes').mockResolvedValue([]); vi.spyOn(api, 'getTags').mockResolvedValue([]); vi.spyOn(api, 'getComments').mockResolvedValue([]); vi.spyOn(api, 'getTaskEvents').mockResolvedValue([]);
    const onOpenSubtask = vi.fn(); const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={queryClient}><ThemeProvider theme={theme}><TaskDetailDrawer projectKey='KAN' item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: details.kind, title: details.title, priority: details.priority, rank: 1 }} onOpenChange={vi.fn()} onOpenSubtask={onOpenSubtask} /></ThemeProvider></QueryClientProvider></MemoryRouter>);
    await screen.findByRole('combobox', { name: 'Tipo' });
    fireEvent.click(screen.getByRole('button', { name: 'Subtarefas' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir detalhes da subtarefa Subtarefa com detalhes' }));
    expect(onOpenSubtask).toHaveBeenCalledWith('child-item');
  });
});
