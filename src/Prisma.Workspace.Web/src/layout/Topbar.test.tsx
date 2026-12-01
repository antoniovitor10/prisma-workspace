import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { AppThemeProvider } from '../styles/ThemeMode';
import { OrganizationStateContext, type OrganizationStateValue } from '../features/organizations/OrganizationState';
import { Topbar } from './Topbar';

vi.mock('../preview', () => ({ previewMode: false }));
vi.mock('../components/GlobalActions', () => ({
  GlobalSearchDialog: () => null,
  QuickCreateDialog: () => null,
}));
vi.mock('../features/notifications/NotificationCenter', () => ({
  NotificationCenter: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.spyOn(api, 'getMyActiveTimer').mockResolvedValue(null);
  vi.spyOn(api, 'logout').mockResolvedValue(undefined as never);
  vi.spyOn(api, 'getOrganizationCreation').mockResolvedValue({ canCreate: false });
});

const organizations: OrganizationStateValue['organizations'] = [
  {
    id: 'org-1', name: 'Organização Um', slug: 'org-um', isActive: true,
    locale: 'pt-BR', timeZone: 'America/Recife', weekStartDay: 1, role: 1, isAdministrator: true,
  },
  {
    id: 'org-2', name: 'Organização Dois', slug: 'org-dois', isActive: true,
    locale: 'pt-BR', timeZone: 'America/Recife', weekStartDay: 1, role: 1, isAdministrator: false,
  },
];

function renderTopbar(
  initialEntries: string[] = ['/projects'],
  current: OrganizationStateValue['organizations'][number] = organizations[0],
  lista: OrganizationStateValue['organizations'] = organizations,
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const switchOrganization = vi.fn();
  const orgState: OrganizationStateValue = {
    organizations: lista,
    current,
    switchOrganization,
  };
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <QueryClientProvider client={queryClient}>
        <AppThemeProvider>
          <OrganizationStateContext.Provider value={orgState}>
            <Topbar />
          </OrganizationStateContext.Provider>
        </AppThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { switchOrganization };
}

describe('Topbar', () => {
  it('restaura foco no menu da conta ao cancelar a criação por Escape', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [] });
    vi.spyOn(api, 'getOrganizationCreation').mockResolvedValue({ canCreate: true });
    renderTopbar();
    const opener = await screen.findByRole('button', { name: 'Menu da conta' });
    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nova organização' }));
    const input = screen.getByLabelText('Nome da organização');
    await waitFor(() => expect(input).toHaveFocus());
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nova organização' })).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('oferece Nova organização só quando o servidor permite e troca para a organização criada', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [] });
    vi.spyOn(api, 'getOrganizationCreation').mockResolvedValue({ canCreate: true });
    const created = { ...organizations[0], id: 'org-pessoal', name: 'Pessoal', slug: 'pessoal' };
    const create = vi.spyOn(api, 'createOrganization').mockResolvedValue(created as never);
    const { switchOrganization } = renderTopbar();

    fireEvent.click(await screen.findByRole('button', { name: 'Menu da conta' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nova organização' }));
    fireEvent.change(screen.getByLabelText('Nome da organização'), { target: { value: ' Pessoal ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar organização' }));

    await waitFor(() => expect(switchOrganization).toHaveBeenCalledWith('org-pessoal'));
    expect(create).toHaveBeenCalledWith({ name: 'Pessoal' });
    expect(screen.queryByRole('dialog', { name: 'Nova organização' })).not.toBeInTheDocument();
  });

  it('esconde Nova organização para quem não é administrador da plataforma', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [] });
    renderTopbar();

    await waitFor(() => expect(api.getOrganizationCreation).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: 'Menu da conta' }));
    expect(await screen.findByRole('menuitem', { name: 'Sair' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Nova organização' })).not.toBeInTheDocument();
  });

  it('abre Meu Tempo pelo menu da conta em qualquer tela', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [] });
    vi.spyOn(api, 'getMyWeeklyTime').mockResolvedValue({ weekStart: '2026-11-30', days: [{ date: '2026-11-30', totalSeconds: 5400, totalHours: 1.5 }] });
    renderTopbar();

    fireEvent.click(await screen.findByRole('button', { name: 'Menu da conta' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Meu Tempo' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Meu Tempo' }));
    expect(await dialog.findByText('Semana de 30/11')).toBeVisible();
  });

  it('não oferece Meu Tempo ao solicitante externo', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 8, allowedPermissions: [] });
    renderTopbar(['/requests'], { ...organizations[0], role: 8 });

    fireEvent.click(await screen.findByRole('button', { name: 'Menu da conta' }));
    expect(await screen.findByRole('menuitem', { name: 'Sair' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Meu Tempo' })).not.toBeInTheDocument();
  });

  it('exibe a navegação principal e os controles globais no cabeçalho', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [], canCreateTasks: true });
    renderTopbar();

    // D88: a navegação global voltou ao cabeçalho; a lateral é só contexto de projeto.
    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).getByRole('link', { name: 'Início' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Projetos' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Solicitações' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Relatórios' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Novo item' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir pesquisa global (Ctrl K)' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Selecionar organização' })).toBeInTheDocument();
  });

  it('mostra Relatórios no cabeçalho com a permissão de visualizar relatório', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [10] });
    renderTopbar();

    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    await waitFor(() =>
      expect(within(nav).getByRole('link', { name: 'Relatórios' })).toBeInTheDocument());
  });

  it('mantém Equipes identificável e ativa sem depender do espaço disponível para o texto', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [1, 10] });
    renderTopbar(['/teams']);

    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    const teams = await within(nav).findByRole('link', { name: 'Equipes' });
    expect(teams).toHaveAttribute('title', 'Equipes');
    expect(teams).toHaveAttribute('aria-current', 'page');
    expect(teams).toHaveTextContent('Equipes');
  });

  it('oculta o espaço de trabalho do solicitante externo (papel 8)', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 8, allowedPermissions: [] });
    renderTopbar(['/requests'], { ...organizations[0], role: 8 });

    // Portão real de permissão: quem só abre solicitação não deve ver o espaço interno.
    // A cobertura disto se perdeu quando a navegação migrou do trilho para o cabeçalho.
    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    await waitFor(() =>
      expect(within(nav).queryByRole('link', { name: 'Início' })).not.toBeInTheDocument());
    expect(within(nav).queryByRole('link', { name: 'Meu trabalho' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Projetos' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Solicitações' })).toBeInTheDocument();
  });

  it('esconde o seletor de organização quando existe apenas uma', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [], canCreateTasks: true });
    renderTopbar(['/home'], organizations[0], [organizations[0]]);

    expect(await screen.findByRole('button', { name: 'Novo item' })).toBeInTheDocument();
    // Com uma organização o seletor não oferece escolha alguma: só ocupava espaço.
    expect(screen.queryByRole('combobox', { name: 'Selecionar organização' })).not.toBeInTheDocument();
  });

  it('abre o menu mobile e fecha com Escape devolvendo o foco ao hambúrguer', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [] });
    renderTopbar();

    const hamburger = document.querySelector('button[aria-label="Abrir menu"]') as HTMLButtonElement | null;
    expect(hamburger).toBeTruthy();
    fireEvent.click(hamburger!);

    const dialog = await screen.findByRole('dialog', { name: 'Menu de navegação', hidden: true });
    expect(dialog).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu de navegação', hidden: true })).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(hamburger));
  });
});

it('fecha o menu Novo item por Escape e devolve foco ao acionador', async () => {
  vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 1, allowedPermissions: [], canCreateTasks: true });
  renderTopbar();
  const trigger = await screen.findByRole('button', { name: 'Novo item' });
  fireEvent.click(trigger);
  expect(screen.getByRole('menu', { name: 'Selecione o tipo de item' })).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('menu', { name: 'Selecione o tipo de item' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('avisa as outras telas quando o cronômetro é parado no topo', async () => {
  vi.spyOn(api, 'getMyActiveTimer').mockResolvedValue({ id: 't', workItemId: 'item-1', workItemTitle: 'Tarefa', startedAt: '2026-10-08T12:00:00Z' } as never);
  const stop = vi.spyOn(api, 'stopTimer').mockResolvedValue(undefined);
  const changed = vi.fn();
  window.addEventListener('timer-change', changed);
  renderTopbar();
  fireEvent.click(await screen.findByTitle('Parar apontamento'));
  await waitFor(() => expect(stop).toHaveBeenCalledWith('item-1'));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  window.removeEventListener('timer-change', changed);
});

it('esconde Novo item de quem não pode criar', async () => {
  vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 10, allowedPermissions: [1, 10], canCreateTasks: false });
  renderTopbar();
  // Equipes só entra no menu depois que a permissão chega.
  expect((await screen.findAllByText('Equipes')).length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Novo item', hidden: true })).not.toBeInTheDocument();
});
