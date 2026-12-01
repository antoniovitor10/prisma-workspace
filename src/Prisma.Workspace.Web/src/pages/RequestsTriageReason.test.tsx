import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OrganizationStateContext, type OrganizationStateValue } from '../features/organizations/OrganizationState';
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
const other = { ...request, id: 'request-2', protocol: 'P-2', title: 'Outro pedido' };

const organization = (role: number) => ({
  id: 'org', name: 'Oficina', slug: 'oficina', isActive: true, locale: 'pt-BR', timeZone: 'America/Maceio',
  weekStartDay: 1, role, isAdministrator: false,
});

function renderRequests({ path = '/requests', role = 1 } = {}) {
  const value: OrganizationStateValue = { organizations: [], current: organization(role), switchOrganization: () => undefined };
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={theme}>
          <OrganizationStateContext.Provider value={value}><Requests /></OrganizationStateContext.Provider>
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const prompt = vi.fn();
beforeEach(() => {
  vi.stubGlobal('prompt', prompt);
  vi.spyOn(api, 'getExternalRequests').mockResolvedValue([request, other]);
  vi.spyOn(api, 'getProjects').mockResolvedValue([]);
  vi.spyOn(api, 'getOrganizationMembers').mockResolvedValue([]);
  vi.spyOn(api, 'getBoardStages').mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  expect(prompt).not.toHaveBeenCalled();
  prompt.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('recusar abre um diálogo que avisa do envio, exige a justificativa e manda só ela', async () => {
  const triage = vi.spyOn(api, 'triageExternalRequest').mockResolvedValue({ ...request, triageStatus: 4 });
  renderRequests();
  fireEvent.click(await screen.findByRole('button', { name: /P-1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Recusar' }));
  const dialog = await screen.findByRole('dialog', { name: 'Recusar solicitação' });
  expect(dialog.textContent).toMatch(/será enviada ao solicitante/);
  const field = within(dialog).getByLabelText('Justificativa da recusa');
  expect((field as HTMLTextAreaElement).required).toBe(true);
  const submit = within(dialog).getByRole('button', { name: 'Recusar e enviar' }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.change(field, { target: { value: '   ' } });
  expect(submit.disabled).toBe(true);
  fireEvent.change(field, { target: { value: ' Fora do escopo. ' } });
  fireEvent.click(submit);
  await waitFor(() => expect(triage).toHaveBeenCalledWith('P-1', { action: 3, reason: 'Fora do escopo.' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(triage).toHaveBeenCalledTimes(1);
});

it('cancelar e Esc fecham sem enviar nada', async () => {
  const triage = vi.spyOn(api, 'triageExternalRequest').mockResolvedValue(request);
  renderRequests();
  fireEvent.click(await screen.findByRole('button', { name: /P-1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Recusar' }));
  fireEvent.change(await screen.findByLabelText('Justificativa da recusa'), { target: { value: 'texto' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pedir informações' }));
  fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(triage).not.toHaveBeenCalled();
});

it('pedir informações manda a mensagem; o erro aparece no diálogo e o texto não se perde', async () => {
  const triage = vi.spyOn(api, 'triageExternalRequest').mockRejectedValueOnce(new Error('Sem conexão.')).mockResolvedValue(request);
  renderRequests();
  fireEvent.click(await screen.findByRole('button', { name: /P-1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Pedir informações' }));
  const field = await screen.findByLabelText('Quais informações o solicitante deve complementar?') as HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: 'Qual o setor?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
  expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('Sem conexão.');
  expect(field.value).toBe('Qual o setor?');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar pedido' }).getAttribute('aria-busy')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(triage).toHaveBeenLastCalledWith('P-1', { action: 4, message: 'Qual o setor?' });
});

it('o link da busca ou da notificação abre a solicitação pedida e não prende a escolha', async () => {
  renderRequests({ path: '/requests?request=request-2' });
  expect(await screen.findByRole('heading', { name: 'Outro pedido' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /P-1/ }));
  expect(await screen.findByRole('heading', { name: 'Pedido' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Outro pedido' })).toBeNull();
});

it('solicitante externo acompanha sem triagem nem consultas internas', async () => {
  renderRequests({ role: 8 });
  expect(await screen.findByRole('heading', { name: 'Minhas solicitações' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /P-1/ }));
  expect(screen.getByRole('heading', { name: /Situação · Nova/ })).toBeTruthy();
  for (const name of ['Aceitar', 'Recusar', 'Pedir informações', 'Enviar ao Kanban', 'Enviar resposta', /Abrir tarefa/])
    expect(screen.queryByRole('button', { name })).toBeNull();
  expect(api.getProjects).not.toHaveBeenCalled();
  expect(api.getOrganizationMembers).not.toHaveBeenCalled();
  expect(api.getBoardStages).not.toHaveBeenCalled();
});
