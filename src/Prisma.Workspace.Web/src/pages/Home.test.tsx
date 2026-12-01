import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { homeRows, readHomePreferences, type HomeBlockId } from '../features/home/homePreferences';
import { OrganizationStateContext, type OrganizationStateValue } from '../features/organizations/OrganizationState';
import { api } from '../services/api';
import { AppThemeProvider } from '../styles/ThemeMode';
import { Home } from './Home';

const organization: OrganizationStateValue['organizations'][number] = {
  id: 'org-1', name: 'Prisma Labs', slug: 'prisma-labs', isActive: true,
  locale: 'pt-BR', timeZone: 'America/Sao_Paulo', weekStartDay: 1, role: 1, isAdministrator: true,
};

const KEY = 'prisma_workspace_home_preferences:org-1:user-1';

function renderHome() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const state: OrganizationStateValue = { organizations: [organization], current: organization, switchOrganization: vi.fn() };
  render(<MemoryRouter initialEntries={['/home']}><QueryClientProvider client={queryClient}><AppThemeProvider><OrganizationStateContext.Provider value={state}><Routes><Route path="/home" element={<Home/>}/><Route path="/me/tasks" element={<div>Fila pessoal</div>}/></Routes></OrganizationStateContext.Provider></AppThemeProvider></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, 'getOrganizationId').mockReturnValue('org-1');
  vi.spyOn(api, 'getUserId').mockReturnValue('user-1');
  vi.spyOn(api, 'getMyWork').mockResolvedValue({
    summary: { assigned: 8, today: 3, thisWeek: 6, overdue: 2, blocked: 1, pendingApprovals: 0 },
    tasks: [{ id: 'task-1', number: 42, title: 'Revisar jornada inicial', boardId: 'board-1', boardName: 'Produto', projectKey: 'PRISMA', stageName: 'Em andamento', priority: 3, today: true, overdue: true, blocked: false }],
    importantNotifications: [],
  } as never);
  vi.spyOn(api, 'getProjects').mockResolvedValue([{ id: 'project-1', key: 'PRISMA', name: 'Prisma WorkSpace', boards: [{ id: 'board-1', name: 'Produto' }], teams: [], updatedAt: '2026-09-03' }]);
  vi.spyOn(api, 'getMyWeeklyTime').mockResolvedValue({ weekStart: '2026-11-30', days: [{ date: '2026-11-30', totalSeconds: 5400, totalHours: 1.5 }] });
  vi.spyOn(api, 'getMyActiveTimer').mockResolvedValue(null);
  vi.spyOn(api, 'getBoards').mockResolvedValue([{ id: 'board-1', name: 'Produto', projectId: 'project-1' }]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('Home', () => {
  it('resume prioridades reais e oferece continuidade para o trabalho e projetos', async () => {
    renderHome();

    expect(await screen.findByRole('heading', { name: 'O trabalho que importa, claro desde o primeiro olhar.' })).toBeInTheDocument();
    expect(await screen.findByText(/Revisar jornada inicial/)).toBeInTheDocument();
    expect(await screen.findByText('Prisma WorkSpace')).toBeInTheDocument();
    expect(screen.queryByText(/PRISMA/)).not.toBeInTheDocument();
    expect(await screen.findByText('8')).toBeInTheDocument();
    expect(await screen.findByText('2')).toBeInTheDocument();

    // Meu Tempo e o quadro aparecem direto na entrada, sem clique.
    expect(await screen.findByRole('region', { name: 'Meu Tempo' })).toBeVisible();
    expect(await screen.findByText(/^Semana/)).toHaveTextContent('Semana 1h30');
    expect(await screen.findByRole('combobox', { name: 'Quadro favorito' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /Ver meu trabalho/ }));
    expect(await screen.findByText('Fila pessoal')).toBeInTheDocument();
  });
});

describe('painel pessoal', () => {
  const NAMES = ['Meu Tempo', 'Seu quadro', 'Resumo', 'Sua prioridade agora', 'Projetos recentes', 'Acesso rápido'];
  const openDialog = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Personalizar painel' }));
    return within(await screen.findByRole('dialog', { name: 'Personalizar painel' }));
  };
  const blockNames = (dialog: Awaited<ReturnType<typeof openDialog>>) =>
    dialog.getAllByRole('checkbox').map(checkbox => checkbox.getAttribute('aria-label'));
  const position = (element: HTMLElement) => [...document.querySelectorAll('*')].indexOf(element);

  it('desliga e religa um bloco na hora e lembra ao voltar', async () => {
    renderHome();
    await screen.findByText(/Revisar jornada inicial/);
    const dialog = await openDialog();
    expect(blockNames(dialog)).toEqual(NAMES);
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Sua prioridade agora' }));
    expect(screen.queryByText(/Revisar jornada inicial/)).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Concluir' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    cleanup();
    renderHome();
    expect(await screen.findByText('Projetos recentes')).toBeVisible();
    expect(screen.queryByText('Sua prioridade agora')).not.toBeInTheDocument();
    fireEvent.click((await openDialog()).getByRole('checkbox', { name: 'Sua prioridade agora' }));
    expect(await screen.findByText(/Revisar jornada inicial/)).toBeInTheDocument();
  });

  it('muda a ordem com subir e descer, mantém o foco na ponta e lembra a ordem', async () => {
    renderHome();
    const dialog = await openDialog();
    const up = () => dialog.getByRole('button', { name: 'Subir Acesso rápido' });
    up().focus();
    for (let step = 0; step < 5; step++) fireEvent.click(up());
    expect(blockNames(dialog)).toEqual(['Acesso rápido', ...NAMES.slice(0, 5)]);
    expect(dialog.getByText('Acesso rápido agora é o bloco 1 de 6.')).toBeInTheDocument();
    expect(up()).toHaveFocus();
    expect(up()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(up());
    expect(blockNames(dialog)[0]).toBe('Acesso rápido');
    fireEvent.click(dialog.getByRole('button', { name: 'Descer Meu Tempo' }));
    expect(blockNames(dialog).slice(0, 3)).toEqual(['Acesso rápido', 'Seu quadro', 'Meu Tempo']);

    cleanup();
    renderHome();
    const shortcuts = await screen.findByRole('heading', { name: 'Acesso rápido' });
    const time = await screen.findByRole('heading', { name: 'Meu Tempo' });
    const board = screen.getByRole('heading', { name: 'Seu quadro' });
    expect(position(shortcuts)).toBeLessThan(position(board));
    expect(position(board)).toBeLessThan(position(time));
  });

  it('com tudo desligado a saudação e o botão continuam e nada é consultado', async () => {
    localStorage.setItem(KEY, JSON.stringify({ hidden: ['time', 'board', 'summary', 'focus', 'projects', 'shortcuts'] }));
    renderHome();
    expect(screen.getByRole('heading', { name: 'O trabalho que importa, claro desde o primeiro olhar.' })).toBeVisible();
    expect(screen.getByText(/Seu painel está sem blocos/)).toBeVisible();
    const dialog = await openDialog();
    expect(dialog.getAllByRole('checkbox').every(checkbox => !(checkbox as HTMLInputElement).checked)).toBe(true);
    for (const call of [api.getMyWork, api.getProjects, api.getBoards, api.getMyWeeklyTime, api.getMyActiveTimer])
      expect(call).not.toHaveBeenCalled();

    fireEvent.click(dialog.getByRole('button', { name: 'Restaurar padrão' }));
    expect(await screen.findByText(/Revisar jornada inicial/)).toBeInTheDocument();
    expect(readHomePreferences()).toMatchObject({ hidden: [], order: ['time', 'board', 'summary', 'focus', 'projects', 'shortcuts'] });
    expect(dialog.getByText('Painel de volta ao padrão.')).toBeInTheDocument();
  });

  it('consulta compartilhada continua enquanto um bloco precisar dela', async () => {
    localStorage.setItem(KEY, JSON.stringify({ hidden: ['time', 'board', 'focus', 'shortcuts', 'projects'] }));
    renderHome();
    expect(await screen.findByText('8')).toBeVisible();
    expect(api.getMyWork).toHaveBeenCalledTimes(1);
    expect(api.getProjects).not.toHaveBeenCalled();
    expect(api.getBoards).not.toHaveBeenCalled();

    cleanup();
    vi.mocked(api.getMyWork).mockClear();
    localStorage.setItem(KEY, JSON.stringify({ hidden: ['time', 'summary', 'focus', 'shortcuts', 'projects'] }));
    renderHome();
    await waitFor(() => expect(api.getBoards).toHaveBeenCalled());
    expect(api.getProjects).toHaveBeenCalled();
    expect(api.getMyWork).not.toHaveBeenCalled();
  });

  it('erro de bloco desligado não vira aviso', async () => {
    vi.mocked(api.getMyWork).mockRejectedValue(new Error('falhou'));
    localStorage.setItem(KEY, JSON.stringify({ hidden: ['summary', 'focus'] }));
    renderHome();
    expect(await screen.findByText('Prisma WorkSpace')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('preferência inválida volta ao padrão e bloco desconhecido é ignorado', () => {
    const order: HomeBlockId[] = ['time', 'board', 'summary', 'focus', 'projects', 'shortcuts'];
    for (const invalid of ['{quebrado', 'null', '[]', '3', '{"order":"x","hidden":{},"timeDaysOpen":"sim"}']) {
      localStorage.setItem(KEY, invalid);
      expect(readHomePreferences()).toEqual({ order, hidden: [], timeDaysOpen: false });
    }
    localStorage.setItem(KEY, JSON.stringify({ order: ['focus', 'antigo', 'focus', 4, 'time'], hidden: ['antigo', 'board', null] }));
    expect(readHomePreferences()).toEqual({
      order: ['focus', 'time', 'board', 'summary', 'projects', 'shortcuts'], hidden: ['board'], timeDaysOpen: false,
    });
  });

  it('guarda o painel por pessoa e por organização', async () => {
    renderHome();
    fireEvent.click((await openDialog()).getByRole('checkbox', { name: 'Resumo' }));
    expect(readHomePreferences().hidden).toEqual(['summary']);
    vi.mocked(api.getUserId).mockReturnValue('user-2');
    expect(readHomePreferences().hidden).toEqual([]);
    vi.mocked(api.getUserId).mockReturnValue('user-1');
    vi.mocked(api.getOrganizationId).mockReturnValue('org-2');
    expect(readHomePreferences().hidden).toEqual([]);
  });

  it('agrupa os blocos em linhas respeitando a ordem', () => {
    const rows = (order: HomeBlockId[]) => homeRows({ order, hidden: [], timeDaysOpen: false });
    expect(rows(['time', 'focus', 'projects', 'shortcuts'])).toEqual([
      { kind: 'wide', id: 'time' }, { kind: 'columns', columns: [['focus'], ['projects', 'shortcuts']] },
    ]);
    expect(rows(['projects', 'focus', 'shortcuts'])).toEqual([{ kind: 'columns', columns: [['projects'], ['focus'], ['shortcuts']] }]);
    expect(rows(['projects', 'shortcuts', 'board', 'focus'])).toEqual([
      { kind: 'columns', columns: [['projects'], ['shortcuts']] }, { kind: 'wide', id: 'board' }, { kind: 'columns', columns: [['focus']] },
    ]);
  });
});
