import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/test';
import { BoardFactory, withBoardFactory, type BoardSession, type BoardStage } from './fixtures/boards';

const isoMais = (dias: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

async function entrarComo(page: Page, session: BoardSession) {
  await page.evaluate(value => {
    localStorage.setItem('prisma_workspace_token', value.accessToken);
    localStorage.setItem('prisma_workspace_organization', value.organizationId);
  }, { accessToken: session.accessToken, organizationId: session.organizationId });
}

/** Espera a resposta da permissão do projeto antes de afirmar que algo não existe. */
async function abrir(page: Page, projectId: string, path: string) {
  const access = page.waitForResponse(response => new URL(response.url()).pathname === `/api/projects/${projectId}/access`);
  await page.goto(path);
  expect((await access).status()).toBe(200);
}

async function cenario(f: BoardFactory) {
  const board = await f.board();
  const stages = await f.get<BoardStage[]>(`/api/Stages/board/${board.id}`);
  const item = await f.item(board.id, stages[0].id, { kind: 5 });
  return { board, stages, item };
}

const status = async (f: BoardFactory, path: string, method: string, data: unknown, session: BoardSession) =>
  (await f.api(path, method, data, session)).status();

test('Membro trabalha nas tarefas e não administra o projeto nem a organização', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const member = await f.member(6, 2);
    const { board, stages, item } = await cenario(f);

    // API: o que pode.
    expect(await status(f, '/api/WorkItems', 'POST', { boardId: board.id, stageId: stages[0].id, title: f.name('do membro'), priority: 1, position: 1 }, member)).toBe(201);
    expect((await f.api('/api/WorkItems/move', 'POST', { workItemId: item.id, destinationStageId: stages[1].id, position: 1 }, member)).ok()).toBe(true);
    expect((await f.api(`/api/WorkItems/${item.id}/comments`, 'POST', { text: 'Comentário do membro' }, member)).ok()).toBe(true);
    expect((await f.api(`/api/projects/${f.projectId}/wiki/pages`, 'POST', { parentPageId: null, title: 'Do membro' }, member)).ok()).toBe(true);
    // API: o que não pode.
    expect(await status(f, '/api/projects', 'POST', { name: f.name('negado'), nature: 1, workType: 1 }, member)).toBe(403);
    expect(await status(f, '/api/teams', 'POST', { name: f.name('negada') }, member)).toBe(403);
    expect(await status(f, '/api/tags', 'POST', { name: f.name('negada') }, member)).toBe(403);
    expect(await status(f, `/api/projects/${f.projectId}/sprints`, 'POST', { name: 'Negada', startDate: isoMais(0), endDate: isoMais(5) }, member)).toBe(403);
    expect(await status(f, `/api/WorkItems/${item.id}/assignees`, 'POST', { userId: f.actorId }, member)).toBe(403);
    expect(await status(f, `/api/projects/${f.projectId}/backlog/order`, 'PUT', { orderedIds: [item.id] }, member)).toBe(404);
    expect(await status(f, '/api/Boards', 'POST', { name: f.name('negado'), projectId: f.projectId }, member)).toBe(404);
    expect(await status(f, `/api/projects/${f.projectId}/archive`, 'POST', undefined, member)).toBe(404);

    // Tela.
    await entrarComo(page, member);
    await abrir(page, f.projectId, `/projects/${f.projectId}/boards`);
    await expect(page.getByRole('button', { name: 'Novo Card', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo Quadro', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nova Coluna', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Excluir coluna/ })).toHaveCount(0);
    await page.goto('/projects');
    await expect(page.getByRole('heading', { name: 'Projetos', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo item', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo projeto', exact: true })).toHaveCount(0);
    await abrir(page, f.projectId, `/projects/${f.projectId}/backlog`);
    await expect(page.getByRole('button', { name: `Mover ${item.title}`, exact: true })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: `Título de ${item.title}`, exact: true })).toHaveAttribute('readonly', '');
    await abrir(page, f.projectId, `/projects/${f.projectId}/sprints`);
    await expect(page.getByRole('heading', { name: 'Sprints', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nova sprint', exact: true })).toHaveCount(0);
    await abrir(page, f.projectId, `/projects/${f.projectId}/settings`);
    await expect(page.getByRole('button', { name: 'Salvar alterações', exact: true })).toBeDisabled();
    await page.goto('/teams');
    await expect(page.getByRole('heading', { name: 'Equipes', exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Nome da nova equipe', exact: true })).toHaveCount(0);

    // Detalhe: edita, mas não atribui, não planeja e não arquiva.
    await abrir(page, f.projectId, `/projects/${f.projectId}/backlog?item=${item.id}`);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('combobox', { name: 'Prioridade', exact: true })).toBeEnabled();
    await expect(dialog.getByRole('combobox', { name: 'Responsável principal', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('combobox', { name: 'Sprint da tarefa', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Duplicar', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Arquivar', exact: true })).toHaveCount(0);
  }, 'Membro');
});

test('Somente leitura no projeto vê tudo e não altera nada', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const reader = await f.member(6, 1);
    const { board, stages, item } = await cenario(f);
    const wiki = await (await f.api(`/api/projects/${f.projectId}/wiki/pages`, 'POST', { parentPageId: null, title: 'Leitura' })).json();

    expect((await f.api(`/api/WorkItems/${item.id}`, 'GET', undefined, reader)).status()).toBe(200);
    expect(await status(f, '/api/WorkItems', 'POST', { boardId: board.id, stageId: stages[0].id, title: f.name('negada'), priority: 1, position: 1 }, reader)).toBe(404);
    expect(await status(f, '/api/WorkItems/move', 'POST', { workItemId: item.id, destinationStageId: stages[1].id, position: 1 }, reader)).toBe(404);
    expect(await status(f, `/api/WorkItems/${item.id}/comments`, 'POST', { text: 'negado' }, reader)).toBe(403);
    expect(await status(f, `/api/projects/${f.projectId}/wiki/pages`, 'POST', { parentPageId: null, title: 'negada' }, reader)).toBe(404);
    expect(await status(f, '/api/TimeEntries/start', 'POST', { workItemId: item.id }, reader)).toBe(404);

    await entrarComo(page, reader);
    await abrir(page, f.projectId, `/projects/${f.projectId}/boards`);
    await expect(page.getByText(item.title).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo Card', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mover tarefa para a próxima coluna', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Iniciar cronômetro da tarefa', exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Selecionar tarefas visíveis', exact: true })).toHaveCount(0);
    await abrir(page, f.projectId, `/projects/${f.projectId}/backlog?item=${item.id}`);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('combobox', { name: 'Prioridade', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Duplicar', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Comentários', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Comentários internos' })).toBeVisible();
    await expect(dialog.getByPlaceholder(/Escreva um comentário/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Fechar modal', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Novo item', exact: true })).toHaveCount(0);
    await abrir(page, f.projectId, `/projects/${f.projectId}/wiki/${wiki.id}`);
    await expect(page.getByRole('textbox', { name: 'Título da página', exact: true })).toHaveValue('Leitura');
    await expect(page.getByRole('button', { name: 'Página', exact: true })).toHaveCount(0);
  }, 'Leitura');
});

test('Gestor com papel menor no projeto fica limitado ali e continua gestor no resto', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const manager = await f.member(2, 1);
    const { board, stages } = await cenario(f);
    const created = await f.api('/api/projects', 'POST', { name: f.name('outro'), nature: 1, workType: 1 });
    const other = new BoardFactory(f.request, f.admin, await created.json(), f.batch);
    try {
      const update = (name: string) => ({ name, ownerId: f.actorId, status: 2, methodology: 1, nature: 1, workType: 1, tagIds: [] });
      expect(await status(f, `/api/projects/${f.projectId}`, 'PUT', update('negado'), manager)).toBe(404);
      expect(await status(f, '/api/WorkItems', 'POST', { boardId: board.id, stageId: stages[0].id, title: f.name('negada'), priority: 1, position: 1 }, manager)).toBe(404);
      // O papel menor não pode ser tirado por ele mesmo.
      expect(await status(f, `/api/projects/${f.projectId}/members/${manager.id}`, 'PUT', { role: 5 }, manager)).toBe(404);
      expect(await status(f, `/api/projects/${f.projectId}/members/${manager.id}`, 'DELETE', undefined, manager)).toBe(404);
      expect((await f.api(`/api/projects/${other.projectId}`, 'PUT', update(f.name('renomeado')), manager)).ok()).toBe(true);
      expect((await f.api('/api/Boards', 'POST', { name: f.name('quadro'), projectId: other.projectId }, manager)).status()).toBe(201);

      await entrarComo(page, manager);
      await abrir(page, f.projectId, `/projects/${f.projectId}/boards`);
      await expect(page.getByRole('button', { name: 'Novo Card', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Novo Quadro', exact: true })).toHaveCount(0);
      await abrir(page, other.projectId, `/projects/${other.projectId}/boards`);
      await expect(page.getByRole('button', { name: 'Novo Quadro', exact: true })).toBeVisible();
      await page.goto('/projects');
      await expect(page.getByRole('button', { name: 'Novo projeto', exact: true })).toBeVisible();
    } finally { await other.cleanup(); }
  }, 'Gestor');
});

test('Externo fica no portal mesmo com vínculo no projeto', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const external = await f.member(8, 2);
    const { item } = await cenario(f);
    expect((await f.api(`/api/projects/${f.projectId}`, 'GET', undefined, external)).status()).toBe(404);
    expect(await (await f.api('/api/projects', 'GET', undefined, external)).json()).toEqual([]);
    expect([403, 404]).toContain((await f.api(`/api/WorkItems/${item.id}`, 'GET', undefined, external)).status());
    expect((await f.api('/api/organizations/current/members', 'GET', undefined, external)).status()).toBe(403);

    await entrarComo(page, external);
    const access = page.waitForResponse(response => new URL(response.url()).pathname === '/api/organizations/current/access');
    await page.goto('/');
    expect((await access).status()).toBe(200);
    await expect(page).toHaveURL(/\/requests$/);
    await expect(page.getByRole('heading', { name: 'Solicitações', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo item', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Projetos', exact: true })).toHaveCount(0);
  }, 'Externo');
});

test('a tela oferece quatro perfis e três papéis; perfil antigo aparece, mas não é escolhido de novo', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    for (const role of [3, 4, 5, 7, 9, 10])
      expect(await status(f, '/api/organizations/current/invitations', 'POST', { email: 'perfil-antigo@example.test', role, expiresInDays: 1 }, f.admin)).toBe(400);
    const member = await f.member(6, 2);
    for (const role of [3, 4])
      expect(await status(f, `/api/projects/${f.projectId}/members/${member.id}`, 'PUT', { role }, f.admin)).toBe(400);
    for (const role of [7, 10])
      expect(await status(f, `/api/organizations/current/members/${member.id}`, 'PUT', { role, isActive: true }, f.admin)).toBe(400);

    await page.goto('/settings');
    const invite = page.getByRole('combobox', { name: 'Perfil do convite', exact: true });
    await expect(invite.locator('option')).toHaveText(['Administrador', 'Gestor', 'Membro', 'Externo']);
    // O ambiente de demonstração tem alguém com perfil antigo, que segue visível e pode ser trocado.
    const legacy = page.locator('select[aria-label^="Perfil de"] option:checked', { hasText: '(perfil antigo)' });
    await expect(legacy.first()).toBeAttached();
    await expect(page.getByRole('combobox', { name: `Perfil de ${member.name}`, exact: true }).locator('option'))
      .toHaveText(['Administrador', 'Gestor', 'Membro', 'Externo']);

    await page.goto(`/projects/${f.projectId}/settings`);
    await page.getByRole('button', { name: 'Pessoas e equipes', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Papel do novo membro', exact: true }).locator('option'))
      .toHaveText(['Somente leitura', 'Membro', 'Gestor']);
  }, 'Perfis');
});
