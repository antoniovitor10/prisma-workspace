import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import { Requests } from './Requests';

vi.mock('../preview', () => ({ previewMode: false, previewProject: null }));
vi.mock('../components/TaskDetailDrawer', () => ({ TaskDetailDrawer: () => null }));

const request = {
  id: 'request-1', protocol: 'P-1', projectId: 'project-1', projectKey: 'PRD', projectName: 'Produto', boardId: 'board-1',
  workItemId: 'item-1', workItemNumber: 10, title: 'Pedido', status: 'Nova', priority: 1, requesterName: 'Cliente',
  requesterEmail: 'c@example.test', triageStatus: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
  submittedValues: {}, triageEvents: [], messages: [], attachments: [],
};

beforeEach(() => {
  vi.spyOn(api, 'getExternalRequests').mockResolvedValue([request]);
  vi.spyOn(api, 'getProjects').mockResolvedValue([
    { id: 'project-1', name: 'Produto', boards: [{ id: 'board-1', name: 'Quadro 1' }], teams: [], members: [] },
    { id: 'project-2', name: 'Destino', boards: [{ id: 'board-2', name: 'Quadro 2' }], teams: [], members: [] },
  ]);
  vi.spyOn(api, 'getOrganizationMembers').mockResolvedValue([]);
  vi.spyOn(api, 'getBoardStages').mockImplementation(async (board: string) => board === 'board-2'
    ? [{ id: 'depois', name: 'Fazendo', position: 200 }, { id: 'primeira', name: 'Fazer', position: 100 }]
    : [{ id: 'origem', name: 'Entrada', position: 100 }]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('relaciona ao projeto mandando a coluna: a primeira por padrão ou a escolhida', async () => {
  const triage = vi.spyOn(api, 'triageExternalRequest').mockResolvedValue(request);
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={theme}><Requests /></ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /P-1/ }));
  fireEvent.change(await screen.findByLabelText('Projeto'), { target: { value: 'project-2' } });
  await screen.findByRole('option', { name: 'Fazer' });
  fireEvent.click(screen.getByRole('button', { name: 'Relacionar ao projeto' }));
  await waitFor(() => expect(triage).toHaveBeenLastCalledWith('P-1',
    expect.objectContaining({ action: 9, projectId: 'project-2', boardId: 'board-2', stageId: 'primeira' })));
});

it('usa a coluna escolhida', async () => {
  const triage = vi.spyOn(api, 'triageExternalRequest').mockResolvedValue(request);
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={theme}><Requests /></ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /P-1/ }));
  fireEvent.change(await screen.findByLabelText('Projeto'), { target: { value: 'project-2' } });
  await screen.findByRole('option', { name: 'Fazendo' });
  fireEvent.change(screen.getByLabelText('Coluna do Kanban'), { target: { value: 'depois' } });
  fireEvent.click(screen.getByRole('button', { name: 'Relacionar ao projeto' }));
  await waitFor(() => expect(triage).toHaveBeenLastCalledWith('P-1', expect.objectContaining({ stageId: 'depois' })));
});
