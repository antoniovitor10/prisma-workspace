import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'styled-components';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import type { WorkItemDetails } from '../types/scrum';
import { formatHours } from '../utils/formatHours';
import { TaskDetailDrawer } from './TaskDetailDrawer';

const base: WorkItemDetails = {
  id: 'blocks-item', number: 31, reference: 'KAN-31', projectId: 'project-1', projectKey: 'KAN',
  boardId: 'board', boardName: 'Produto', stageId: 'stage-1', stageName: 'A fazer', kind: 5, origin: 1,
  title: 'Organizar o detalhe', priority: 1, participants: [],
  createdAt: '2026-11-21T10:00:00Z', updatedAt: '2026-11-21T10:00:00Z',
  estimatedHours: 12, remainingHours: 12, realizedHours: 1105.58, tags: [], isArchived: false, checklist: [], subtasks: [],
  attachmentsCount: 0, commentsCount: 0, followerIds: [], isFollowing: false, links: [],
  customFields: [{ fieldId: 'field-1', name: 'Sistema afetado', type: 1, isRequired: false, value: '' }] as unknown as WorkItemDetails['customFields'],
  version: 'v1',
};

function renderDrawer(overrides: Partial<WorkItemDetails> = {}) {
  const details = { ...base, ...overrides };
  vi.spyOn(api, 'getToken').mockReturnValue('jwt');
  vi.spyOn(api, 'getWorkItemDetails').mockImplementation(async () => ({ ...details }));
  vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'project-1', teams: [{ id: 'team-1', name: 'Portal' }] });
  vi.spyOn(api, 'getProjectSprints').mockResolvedValue([{ id: 'sprint-1', name: 'Sprint 10', status: 1 }]);
  vi.spyOn(api, 'getBoards').mockResolvedValue([]);
  vi.spyOn(api, 'getBoardStages').mockResolvedValue([{ id: 'stage-1', name: 'A fazer' }]);
  for (const method of ['getAssignableUsers', 'getAttachments', 'getTaskTypes', 'getTags', 'getComments', 'getTaskEvents', 'getTimeEntriesByWorkItem', 'getTaskWikiPages'] as const)
    vi.spyOn(api, method).mockResolvedValue([]);
  vi.spyOn(api, 'getRunningTimeEntry').mockResolvedValue(null);
  const updateWorkItem = vi.spyOn(api, 'updateWorkItem').mockImplementation(async (_id, payload) => {
    Object.assign(details, payload);
    return undefined;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><ThemeProvider theme={theme}>
    <TaskDetailDrawer projectKey="KAN" item={{ id: details.id, boardId: details.boardId, boardName: details.boardName, kind: 5, title: details.title, priority: 1, rank: 1 }} onOpenChange={vi.fn()} />
  </ThemeProvider></QueryClientProvider></MemoryRouter>);
  return { updateWorkItem };
}
const block = async (name: string) => within((await screen.findByRole('heading', { level: 2, name })).parentElement as HTMLElement);

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('blocos do detalhe da tarefa', () => {
  it('cada assunto tem bloco com título próprio e todos os campos continuam lá', async () => {
    renderDrawer();
    expect((await block('Critérios de aceite')).getByRole('textbox', { name: 'Critérios de aceite' })).toBeInTheDocument();
    const main = await block('Dados principais');
    for (const name of ['Status', 'Responsável principal', 'Prioridade', 'Tipo']) expect(main.getByRole('combobox', { name })).toBeInTheDocument();
    const planning = await block('Planejamento');
    expect(planning.getByLabelText('Data de início')).toHaveAttribute('type', 'date');
    expect(planning.getByLabelText('Prazo')).toHaveAttribute('type', 'date');
    expect(await planning.findByRole('combobox', { name: 'Sprint da tarefa' })).toBeInTheDocument();
    const effort = await block('Esforço');
    expect(effort.getByRole('spinbutton', { name: 'Horas previstas' })).toHaveValue(12);
    for (const name of ['Descrição', 'Responsáveis da tarefa', 'Classificação', 'Dependências e bloqueios', 'Campos personalizados', 'Apontamento de horas', 'Páginas do wiki'])
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();

    expect(main.queryByRole('combobox', { name: 'Origem' })).not.toBeInTheDocument();
    fireEvent.click(main.getByRole('button', { name: /^Mais campos/ }));
    for (const name of ['Equipe', 'Origem']) expect(main.getByRole('combobox', { name })).toBeInTheDocument();
    expect(effort.queryByRole('spinbutton', { name: 'Story points' })).not.toBeInTheDocument();
    fireEvent.click(effort.getByRole('button', { name: /^Mais campos/ }));
    expect(effort.getByRole('spinbutton', { name: 'Horas restantes' })).toHaveValue(12);
    expect(effort.getByRole('spinbutton', { name: 'Story points' })).toHaveValue(null);
  });

  it('o topo não repete os campos e o título é editado pelo lápis', async () => {
    const { updateWorkItem } = renderDrawer();
    await block('Dados principais');
    await waitFor(() => expect(screen.getByLabelText('Coluna atual')).toHaveTextContent('A fazer'));
    expect(screen.queryByText('Criação interna', { selector: 'span' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Editar título' }));
    const input = screen.getByRole('textbox', { name: 'Editar título' });
    fireEvent.change(input, { target: { value: 'Detalhe organizado' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(updateWorkItem).toHaveBeenCalledWith('blocks-item', expect.objectContaining({ title: 'Detalhe organizado' })));
    expect(await screen.findByRole('heading', { name: 'Detalhe organizado' })).toBeInTheDocument();
  });

  it('"Mais campos" abre sozinho com valor preenchido e lembra o estado', async () => {
    renderDrawer({ points: 5, teamId: 'team-1' });
    expect(await (await block('Esforço')).findByRole('spinbutton', { name: 'Story points' })).toHaveValue(5);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Equipe' })).toHaveValue('team-1'));
    cleanup();

    renderDrawer({ points: undefined, teamId: undefined });
    const toggle = (await block('Dados principais')).getByRole('button', { name: /^Mais campos/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    cleanup();
    renderDrawer({ points: undefined, teamId: undefined });
    expect((await block('Dados principais')).getByRole('button', { name: /^Mais campos/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('mantém o salvamento automático ao sair do campo e ao escolher na lista', async () => {
    const { updateWorkItem } = renderDrawer();
    await screen.findByText('#31');
    const criteria = (await block('Critérios de aceite')).getByRole('textbox', { name: 'Critérios de aceite' });
    fireEvent.change(criteria, { target: { value: 'Um bloco por assunto' } });
    expect(updateWorkItem).not.toHaveBeenCalled();
    fireEvent.blur(criteria);
    await waitFor(() => expect(updateWorkItem).toHaveBeenLastCalledWith('blocks-item', expect.objectContaining({ acceptanceCriteria: 'Um bloco por assunto' })));
    fireEvent.change(screen.getByRole('combobox', { name: 'Prioridade' }), { target: { value: '3' } });
    await waitFor(() => expect(updateWorkItem).toHaveBeenLastCalledWith('blocks-item', expect.objectContaining({ priority: 3 })));
    const hours = screen.getByRole('spinbutton', { name: 'Horas previstas' });
    fireEvent.change(hours, { target: { value: '7.5' } });
    fireEvent.blur(hours);
    await waitFor(() => expect(updateWorkItem).toHaveBeenLastCalledWith('blocks-item', expect.objectContaining({ estimatedHours: 7.5 })));
  });

  it('horas realizadas saem em pt-BR e só para leitura; o tipo mostra só o nome', async () => {
    renderDrawer();
    const effort = await block('Esforço');
    const realized = await effort.findByDisplayValue('1.105,58 h');
    expect(realized).toHaveAttribute('readonly');
    expect(formatHours(0)).toBe('0,00 h');
    const option = screen.getByRole('combobox', { name: 'Tipo' }).querySelector('option:checked');
    expect(option).toHaveAttribute('label', 'Tarefa');
    expect(option).toHaveAttribute('title', 'Trabalho concreto para entregar uma história.');
  });

  it('marca o campo que a API vai recusar e mostra a recusa da sprint', async () => {
    renderDrawer({ startDate: '2026-12-10', dueDate: '2026-12-20' });
    const due = (await block('Planejamento')).getByLabelText('Prazo');
    await waitFor(() => expect(due).toHaveValue('2026-12-20'));
    fireEvent.change(due, { target: { value: '2026-12-01' } });
    expect(due).toHaveAttribute('aria-invalid', 'true');
    expect(due).toHaveAccessibleDescription('O prazo não pode ser antes da data de início.');
    fireEvent.change(due, { target: { value: '2026-12-21' } });
    expect(due).not.toHaveAttribute('aria-invalid');

    vi.spyOn(api, 'planSprint').mockRejectedValue(new Error('Sprint encerrada.'));
    const sprint = await screen.findByRole('combobox', { name: 'Sprint da tarefa' });
    await screen.findByRole('option', { name: 'Sprint 10' });
    fireEvent.change(sprint, { target: { value: 'sprint-1' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Sprint encerrada.');
  });

  it.each([
    [1, ['Feature', 'História']], [2, ['História']], [3, ['Tarefa']], [5, ['Subtarefa']],
  ])('sob o tipo %s a aba Subtarefas oferece só %j e cria com o tipo aceito', async (kind, labels) => {
    renderDrawer({ kind: kind as number });
    vi.spyOn(api, 'getAssignableUsers').mockResolvedValue([{ id: 'ana', displayName: 'Ana' }]);
    vi.spyOn(api, 'getChecklist').mockResolvedValue([]);
    const create = vi.spyOn(api, 'createWorkItem').mockRejectedValue(new Error('Você não pode criar itens aqui.'));
    await screen.findByText('#31');
    fireEvent.click(screen.getByRole('button', { name: 'Subtarefas' }));
    const select = screen.getByRole('combobox', { name: 'Tipo da subtarefa' });
    expect(within(select).getAllByRole('option').map(option => option.textContent)).toEqual(labels);
    fireEvent.change(screen.getByPlaceholderText('Nova subtarefa (somente título)'), { target: { value: 'Filha' } });
    await screen.findByRole('option', { name: 'Ana' });
    fireEvent.change(screen.getByLabelText('Responsável da subtarefa'), { target: { value: 'ana' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    // A recusa da API aparece no topo e o título digitado continua no campo.
    expect(await screen.findByRole('alert')).toHaveTextContent('Você não pode criar itens aqui.');
    expect(create.mock.calls[0][0].kind).toBe(Number((within(select).getAllByRole('option')[0] as HTMLOptionElement).value));
    expect(screen.getByPlaceholderText('Nova subtarefa (somente título)')).toHaveValue('Filha');
  });

  it.each([[4, 'Bug'], [6, 'Subtarefa']])('o tipo %s explica que não aceita subtarefas em vez de oferecer um formulário que falha', async (kind, label) => {
    renderDrawer({ kind: kind as number });
    vi.spyOn(api, 'getChecklist').mockResolvedValue([]);
    await screen.findByText('#31');
    fireEvent.click(screen.getByRole('button', { name: 'Subtarefas' }));
    expect(screen.getByText(`${label} não aceita subtarefas. Use o checklist para os passos.`)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Tipo da subtarefa' })).not.toBeInTheDocument();
  });

  it('mostra a falha de seguir, duplicar, arquivar, checklist e classificação', async () => {
    renderDrawer();
    vi.spyOn(api, 'setWorkItemFollowing').mockRejectedValue(new Error('Falha ao seguir.'));
    vi.spyOn(api, 'duplicateWorkItem').mockRejectedValue(new Error('Falha ao duplicar.'));
    vi.spyOn(api, 'archiveWorkItem').mockRejectedValue(new Error('Falha ao arquivar.'));
    vi.spyOn(api, 'createTag').mockRejectedValue(new Error('Falha ao criar tag.'));
    vi.spyOn(api, 'getChecklist').mockResolvedValue([]);
    vi.spyOn(api, 'addChecklistItem').mockRejectedValue(new Error('Falha no checklist.'));
    await screen.findByText('#31');
    fireEvent.click(screen.getByTitle('Seguir tarefa'));
    expect(await screen.findByText('Falha ao seguir.')).toBeInTheDocument();
    expect(await screen.findByTitle('Seguir tarefa')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
    expect(await screen.findByText('Falha ao duplicar.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Arquivar' }));
    expect(await screen.findByText('Falha ao arquivar.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Criar tipo ou tag' }));
    fireEvent.change(screen.getByPlaceholderText('Nova tag...'), { target: { value: 'portal' } });
    fireEvent.click(screen.getAllByRole('button', { name: '+ Criar' })[1]);
    expect(await screen.findByText('Falha ao criar tag.')).toHaveAttribute('role', 'alert');
    fireEvent.click(screen.getByRole('button', { name: 'Subtarefas' }));
    fireEvent.change(screen.getByPlaceholderText('Novo item...'), { target: { value: 'passo' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Adicionar' }));
    expect(await screen.findByText('Falha no checklist.')).toHaveAttribute('role', 'alert');
  });
});
