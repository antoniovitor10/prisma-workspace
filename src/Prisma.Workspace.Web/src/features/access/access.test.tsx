import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Kanban } from '../../pages/Kanban';
import { OrganizationSettings } from '../../pages/OrganizationSettings';
import { Projects } from '../../pages/Projects';
import { api } from '../../services/api';
import { theme } from '../../styles/theme';
import { KanbanBulkToolbar } from '../board/KanbanBulkToolbar';
import { OrganizationStateContext, type OrganizationSummary } from '../organizations/OrganizationState';
import { BacklogPlanner } from '../scrum/BacklogPlanner';
import { organizationRoleLabel, organizationRoleOptions, projectRoleLabel, projectRoleOptions } from './roles';
import { fullProjectAccess, noProjectAccess } from './useAccess';

vi.mock('../../preview', async importOriginal => ({ ...await importOriginal<object>(), previewMode: false }));
vi.mock('../board/useBoardRealtime', () => ({ useBoardRealtime: () => undefined }));

const organization: OrganizationSummary = {
  id: 'organization-1', name: 'Prisma Demo', slug: 'prisma-demo', isActive: true, locale: 'pt-BR',
  timeZone: 'America/Sao_Paulo', weekStartDay: 1, role: 1, isAdministrator: true,
};
const member = { ...noProjectAccess, canCreateTasks: true, canEditTasks: true, canMoveTasks: true, canComment: true, canLogTime: true, canEditWiki: true };

async function show(children: ReactNode, path = '/') {
  await act(async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={theme}>
          <OrganizationStateContext.Provider value={{ organizations: [organization], current: organization, switchOrganization: vi.fn() }}>
            <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
          </OrganizationStateContext.Provider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  });
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, 'getBoards').mockResolvedValue([
    { id: 'board-1', name: 'Sustentação', projectId: 'project-1' }, { id: 'board-2', name: 'Outro', projectId: 'project-1' },
  ]);
  vi.spyOn(api, 'getBoardStages').mockResolvedValue([
    { id: 'stage-1', projectId: 'project-1', name: 'A fazer', position: 1000, category: 1 },
    { id: 'stage-2', projectId: 'project-1', name: 'Concluído', position: 2000, category: 5 },
  ]);
  vi.spyOn(api, 'getWorkItems').mockResolvedValue([
    { id: 'item-1', boardId: 'board-1', stageId: 'stage-1', number: 1, title: 'Cartão visto', priority: 1, position: 100, createdAt: '2026-11-30T12:00:00Z' },
  ]);
  vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', key: 'DEMO', teams: [] });
  vi.spyOn(api, 'getProjectSprints').mockResolvedValue([]);
  vi.spyOn(api, 'getTags').mockResolvedValue([]);
  vi.spyOn(api, 'getSavedFilters').mockResolvedValue([]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('perfis e papéis oferecidos', () => {
  it('só os atuais podem ser escolhidos', () => {
    expect(organizationRoleOptions().map(([, label]) => label)).toEqual(['Administrador', 'Gestor', 'Membro', 'Externo']);
    expect(projectRoleOptions().map(([, label]) => label)).toEqual(['Somente leitura', 'Membro', 'Gestor']);
  });

  it('o antigo aparece marcado só para quem já o tem', () => {
    expect(organizationRoleOptions(10).map(([id]) => id)).toEqual([10, 1, 2, 6, 8]);
    expect(organizationRoleLabel(10)).toBe('Visualizador (perfil antigo)');
    expect(organizationRoleLabel(7)).toBe('Desenvolvedor (perfil antigo)');
    expect(projectRoleOptions(3)[0]).toEqual([3, 'Scrum Master (papel antigo)']);
    expect(projectRoleLabel(5)).toBe('Gestor');
  });

  it('a tela de membros oferece os quatro perfis e mantém o antigo de quem tem', async () => {
    vi.spyOn(api, 'getCurrentOrganization').mockResolvedValue(organization);
    vi.spyOn(api, 'getOrganizationMembers').mockResolvedValue([
      { userId: 'u1', name: 'Ana', role: 6, isActive: true, joinedAt: '2026-01-01' },
      { userId: 'u2', name: 'Bia', role: 9, isActive: true, joinedAt: '2026-01-01' },
    ]);
    vi.spyOn(api, 'getPermissionGrants').mockResolvedValue([]);
    vi.spyOn(api, 'getOrganizationWorkflowTemplates').mockResolvedValue([]);
    vi.spyOn(api, 'request').mockResolvedValue({ items: [], total: 0, enabled: false, isPlatformAdministrator: false, canAdministerOrganization: false, remainingTokens: null });
    await show(<OrganizationSettings />);
    const options = (label: string) => Array.from(screen.getByLabelText(label).querySelectorAll('option'), option => option.textContent);
    await waitFor(() => expect(options('Perfil do convite')).toEqual(['Administrador', 'Gestor', 'Membro', 'Externo']));
    expect(options('Perfil de Ana')).toEqual(['Administrador', 'Gestor', 'Membro', 'Externo']);
    expect(options('Perfil de Bia')).toEqual(['Cliente (perfil antigo)', 'Administrador', 'Gestor', 'Membro', 'Externo']);
  });
});

describe('quadro conforme a permissão', () => {
  const open = async () => {
    await show(<Routes><Route path="/boards/:boardId" element={<Kanban />} /></Routes>, '/boards/board-1');
    await screen.findByText(/Cartão visto/);
    await waitFor(() => expect(api.getProjectAccess).toHaveBeenCalledWith('project-1'));
  };
  const present = (name: string | RegExp) => screen.queryAllByRole('button', { name }).length > 0;

  it('somente leitura não mostra nenhuma ação', async () => {
    vi.spyOn(api, 'getProjectAccess').mockResolvedValue(noProjectAccess);
    await open();
    for (const name of ['Novo Card', 'Novo Quadro', 'Excluir Quadro', 'Nova Coluna', 'Mover tarefa para a próxima coluna', 'Iniciar cronômetro da tarefa', /^Editar coluna/])
      expect(present(name), String(name)).toBe(false);
    expect(screen.queryByRole('checkbox', { name: 'Selecionar tarefas visíveis' })).not.toBeInTheDocument();
    expect(screen.getByText('Você está vendo este quadro em modo de leitura.')).toBeInTheDocument();
  });

  it('membro mexe no cartão, mas não no quadro nem na coluna', async () => {
    vi.spyOn(api, 'getProjectAccess').mockResolvedValue(member);
    await open();
    await waitFor(() => expect(present('Novo Card')).toBe(true));
    expect(present('Mover tarefa para a próxima coluna')).toBe(true);
    for (const name of ['Novo Quadro', 'Excluir Quadro', 'Nova Coluna', /^Editar coluna/, /^Excluir coluna/, /^Mover coluna/])
      expect(present(name), String(name)).toBe(false);
  });

  it('gestor no projeto vê tudo', async () => {
    vi.spyOn(api, 'getProjectAccess').mockResolvedValue(fullProjectAccess);
    await open();
    await waitFor(() => expect(present('Novo Quadro')).toBe(true));
    for (const name of ['Novo Card', 'Excluir Quadro', 'Nova Coluna', /^Editar coluna/, /^Excluir coluna/]) expect(present(name), String(name)).toBe(true);
  });

  it('não pisca: antes de a permissão chegar nada é oferecido', async () => {
    vi.spyOn(api, 'getProjectAccess').mockReturnValue(new Promise(() => undefined));
    await open();
    for (const name of ['Novo Card', 'Novo Quadro', 'Nova Coluna']) expect(present(name), name).toBe(false);
  });
});

it('ações em massa mostram só o que o membro pode', () => {
  render(<ThemeProvider theme={theme}><KanbanBulkToolbar selectedCount={1} visibleCount={1} allVisibleSelected={false} stages={[]} users={[]} tags={[]}
    sprints={[]} busy={false} onToggleVisible={vi.fn()} onClear={vi.fn()} onApply={vi.fn()} can={member} /></ThemeProvider>);
  expect(Array.from(screen.getByLabelText('Ação em massa').querySelectorAll('option'), option => option.textContent))
    .toEqual(['Mover para etapa', 'Alterar prioridade', 'Adicionar tag', 'Remover tag']);
});

describe('backlog conforme a permissão', () => {
  const project = { id: 'project-1', key: 'PRD', name: 'Produto', boards: [], teams: [] };
  beforeEach(() => {
    vi.spyOn(api, 'getProjectBacklog').mockResolvedValue([
      { id: 'story-1', number: 11, boardId: 'board', boardName: 'Produto', kind: 3, title: 'Abrir solicitação', priority: 2, rank: 1 },
    ]);
  });

  it.each([
    ['membro', member, { create: true, plan: false }],
    ['somente leitura', noProjectAccess, { create: false, plan: false }],
    ['gestor', fullProjectAccess, { create: true, plan: true }],
  ])('%s', async (_name, access, expected) => {
    vi.spyOn(api, 'getProjectAccess').mockResolvedValue(access);
    await show(<BacklogPlanner project={project} />);
    const handle = await screen.findByRole('button', { name: 'Mover Abrir solicitação' });
    if (expected.plan) await waitFor(() => expect(handle).toBeEnabled()); else expect(handle).toBeDisabled();
    expect(screen.getByLabelText('Título de Abrir solicitação').hasAttribute('readonly')).toBe(!expected.plan);
    await waitFor(() => expect(Boolean(screen.queryByRole('button', { name: 'Novo item' }))).toBe(expected.create));
  });
});

it('quem não cria projeto não vê o botão nem pelo atalho', async () => {
  vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 6, allowedPermissions: [1, 6, 7], canCreateTasks: true });
  vi.spyOn(api, 'getProjects').mockResolvedValue([]);
  await show(<Projects />, '/projects?create=1');
  expect(await screen.findByText('Nenhum projeto disponível.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Novo projeto' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Novo projeto' })).not.toBeInTheDocument();
});
