import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import { Teams } from './Teams';

function renderTeams() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry:false } } });
  return render(<QueryClientProvider client={queryClient}><ThemeProvider theme={theme}><Teams/></ThemeProvider></QueryClientProvider>);
}

beforeEach(() => {
  vi.spyOn(api, 'getTeams').mockResolvedValue([]);
  vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([]);
  vi.spyOn(api, 'getProjects').mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('permissão em equipes', () => {
  it('quem não administra equipes só consulta', async () => {
    vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({ role: 6, allowedPermissions: [1, 6, 7], canCreateTasks: true });
    vi.spyOn(api, 'getTeams').mockResolvedValue([{ id: 't1', name: 'Equipe A', isActive: true, defaultWeeklyCapacityHours: 40,
      totalWeeklyCapacityHours: 40, projectIds: [], members: [{ userId: 'u1', name: 'Ana', weeklyCapacityHours: 40, weekHours: 2 }] }]);
    vi.spyOn(api, 'getProjects').mockResolvedValue([{ id: 'p1', key: 'P', name: 'Projeto A', teams: [], canManageProject: false }]);
    renderTeams();
    expect(await screen.findByLabelText('Capacidade de Ana')).toBeDisabled();
    expect(await screen.findByRole('checkbox', { name: 'Projeto A' })).toBeDisabled();
    expect(screen.queryByPlaceholderText('Nome da nova equipe')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Configurar equipe')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Remover da equipe')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Adicionar membro à equipe')).not.toBeInTheDocument();
  });
});

describe('feedback de equipes', () => {
  it('mostra o erro de criação como alerta junto do formulário', async () => {
    vi.spyOn(api, 'createTeam').mockRejectedValue(new Error('Sem permissão para criar equipes.'));
    renderTeams();

    fireEvent.change(await screen.findByPlaceholderText('Nome da nova equipe'), { target:{ value:'Equipe restrita' } });
    fireEvent.click(screen.getByRole('button', { name:'Criar equipe' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Sem permissão para criar equipes.');
  });
});
