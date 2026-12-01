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

/** Projeto à parte, ao qual as pessoas do cenário não pertencem. */
async function comProjetoRestrito<T>(f: BoardFactory, run: (outro: BoardFactory, nome: string) => Promise<T>) {
  const nome = f.name('restrito');
  const created = await f.api('/api/projects', 'POST', { name: nome, nature: 1, workType: 1 });
  expect(created.status()).toBe(201);
  const outro = new BoardFactory(f.request, f.admin, await created.json(), f.batch);
  try { return await run(outro, nome); } finally { await outro.cleanup(); }
}

test('membro sem vínculo não acha na busca, não move e não cria tarefa em projeto alheio', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const member = await f.member();
    await comProjetoRestrito(f, async outro => {
      const board = await outro.board();
      const stage = await outro.stage(board.id);
      const item = await outro.item(board.id, stage.id);
      const search = `/api/search?q=${encodeURIComponent(item.title)}&limit=20`;

      const corpo = async (response: { json(): Promise<unknown> }) => JSON.stringify(await response.json()).toLowerCase();
      expect(await corpo(await f.api(search))).toContain(item.id);
      const found = await f.api(search, 'GET', undefined, member);
      expect(found.status()).toBe(200);
      expect(await corpo(found)).not.toContain(item.id);

      const move = await f.api('/api/WorkItems/move', 'POST',
        { workItemId: item.id, destinationStageId: stage.id, position: 1 }, member);
      expect(move.status()).toBe(404);
      const create = await f.api('/api/WorkItems', 'POST',
        { boardId: board.id, stageId: stage.id, title: f.name('invasor'), priority: 1, position: 1 }, member);
      expect(create.status()).toBe(404);
      expect(await outro.get<unknown[]>(`/api/WorkItems/board/${board.id}`)).toHaveLength(1);
    });
  }, 'Acesso');
});

test('membro cria card no Kanban assumindo a própria tarefa', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const member = await f.member();
    const other = await f.member();
    const board = await f.board();
    const stage = (await f.get<BoardStage[]>(`/api/Stages/board/${board.id}`))[0];
    const refused = await f.api('/api/WorkItems', 'POST', { boardId: board.id, stageId: stage.id,
      title: f.name('de outra pessoa'), responsibleId: other.id, priority: 1, position: 1 }, member);
    expect(refused.status()).toBe(403);

    await entrarComo(page, member);
    await page.goto(`/boards/${board.id}`);
    const title = f.name('card do membro');
    await page.locator(`[data-stage-id="${stage.id}"]`).getByRole('button', { name: 'Novo Card', exact: true }).click();
    await page.getByPlaceholder('Título do Card', { exact: true }).fill(title);
    const responsible = page.getByRole('combobox', { name: 'Responsável principal da nova tarefa', exact: true });
    await expect(responsible.locator('option')).toHaveCount(2);
    await responsible.selectOption(member.id);
    const saving = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname.toLowerCase() === '/api/workitems');
    await page.getByRole('button', { name: 'Criar Card', exact: true }).click();
    expect((await saving).status()).toBe(201);
    const items = await f.get<Array<{ title: string; responsibleId: string }>>(`/api/WorkItems/board/${board.id}`);
    expect(items.find(item => item.title === title)?.responsibleId).toBe(member.id);
  }, 'Card');
});

test('quem entra por equipe vê o projeto na lista', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const member = await f.member();
    await comProjetoRestrito(f, async (outro, nome) => {
      const created = await f.api('/api/teams', 'POST', { name: f.name('equipe') });
      expect(created.ok(), await created.text()).toBe(true);
      const body = await created.json();
      const teamId: string = typeof body === 'string' ? body : body.id;
      const listed = async () => ((await (await f.api('/api/projects', 'GET', undefined, member)).json()) as Array<{ id: string }>)
        .some(project => project.id === outro.projectId);
      expect((await f.api(`/api/teams/${teamId}/members`, 'POST', { userId: member.id })).ok()).toBe(true);
      expect(await listed()).toBe(false);
      expect((await f.api(`/api/projects/${outro.projectId}/teams/${teamId}`, 'POST')).ok()).toBe(true);
      expect(await listed()).toBe(true);

      await entrarComo(page, member);
      await page.goto('/projects');
      await expect(page.getByText(nome, { exact: true }).first()).toBeVisible();
      await f.api(`/api/projects/${outro.projectId}/teams/${teamId}`, 'DELETE');
      await f.api(`/api/teams/${teamId}`, 'DELETE');
    });
  }, 'Equipe');
});

test('gestor não promove a si mesmo nem convida administrador', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const manager = await f.member(2);
    const own = await f.api(`/api/organizations/current/members/${manager.id}`, 'PUT', { role: 1, isActive: true }, manager);
    expect(own.status()).toBe(400);
    const invited = await f.api('/api/organizations/current/invitations', 'POST',
      { email: 'gestor-nao-convida@example.test', role: 1, expiresInDays: 1 }, manager);
    expect(invited.status()).toBe(400);

    await entrarComo(page, manager);
    await page.goto('/settings');
    const invite = page.getByRole('combobox', { name: 'Perfil do convite', exact: true });
    await expect(invite).toBeVisible();
    await expect(invite.getByRole('option', { name: 'Gestor', exact: true })).toHaveCount(1);
    await expect(invite.getByRole('option', { name: 'Administrador', exact: true })).toHaveCount(0);
  }, 'Gestor');
});

test('sprint vencida pode ser concluída e devolve os itens ao Product Backlog', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const board = await f.board();
    const stage = (await f.get<BoardStage[]>(`/api/Stages/board/${board.id}`)).find(value => value.category === 1)!;
    const item = await f.item(board.id, stage.id, { kind: 5 });
    const name = f.name('sprint');
    const created = await f.api(`/api/projects/${f.projectId}/sprints`, 'POST', { name, startDate: isoMais(-5), endDate: isoMais(5) });
    expect(created.ok(), await created.text()).toBe(true);
    const sprintId: string = await created.json();
    expect((await f.api(`/api/projects/${f.projectId}/backlog/sprint`, 'PUT', { sprintId, workItemIds: [item.id] })).ok()).toBe(true);
    expect((await f.api(`/api/sprints/${sprintId}`, 'PUT', { name, startDate: isoMais(-20), endDate: isoMais(-6) })).ok()).toBe(true);

    await page.goto(`/projects/${f.projectId}/sprints`);
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toContainText('Vencida');
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancelar sprint', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Concluir sprint', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Concluir sprint', exact: true });
    await expect(dialog).toContainText('1 item(ns) não concluído(s)');
    const closing = page.waitForResponse(response => response.url().includes(`/api/sprints/${sprintId}/status`));
    await dialog.getByRole('button', { name: 'Concluir', exact: true }).click();
    expect((await closing).ok()).toBe(true);
    await expect(page.getByRole('button', { name: new RegExp(name) })).toContainText('Concluída');
    await expect(page.getByRole('button', { name: 'Concluir sprint', exact: true })).toHaveCount(0);
    expect((await f.get<{ sprintId: string | null }>(`/api/WorkItems/${item.id}`)).sprintId ?? null).toBeNull();
  }, 'Vencida');
});

test('wiki: sair e voltar logo abre o texto novo e a próxima edição não o apaga', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const first = await (await f.api(`/api/projects/${f.projectId}/wiki/pages`, 'POST', { parentPageId: null, title: 'Primeira' })).json();
    await f.api(`/api/projects/${f.projectId}/wiki/pages`, 'POST', { parentPageId: null, title: 'Segunda' });
    const content = async () => (await f.get<{ contentHtml: string }>(`/api/projects/${f.projectId}/wiki/pages/${first.id}`)).contentHtml;
    const editor = page.locator('.ProseMirror');
    const title = page.getByRole('textbox', { name: 'Título da página', exact: true });

    await page.goto(`/projects/${f.projectId}/wiki/${first.id}`);
    await expect(title).toHaveValue('Primeira');
    await editor.click();
    await page.keyboard.type('texto um');
    // Sai antes do autosave: a gravação acontece na saída e a volta precisa esperar por ela.
    await page.getByText('Segunda', { exact: true }).click();
    await expect(title).toHaveValue('Segunda');
    await page.getByText('Primeira', { exact: true }).click();
    await expect(title).toHaveValue('Primeira');
    await expect(editor).toContainText('texto um');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' texto dois');
    await expect.poll(content).toContain('texto dois');
    expect(await content()).toContain('texto um');
  }, 'Wiki');
});
