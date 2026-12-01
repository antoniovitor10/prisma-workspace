import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures/functional';
import { withBoardFactory, type BoardFactory } from './fixtures/boards';
import { withTimeFactory } from './fixtures/time';

test.use({ timezoneId: 'America/Sao_Paulo' });

const directory = resolve('../../.runlogs/inicio/screenshots');
const utcDay = (days: number) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const todayInBrazil = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dayLabel = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const myTime = (page: Page) => page.getByRole('region', { name: 'Meu Tempo', exact: true });

async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** Projeto próprio com a conta E2E, que pode atribuir pessoas; favorito e uso começam vazios. */
async function withOwnBoard(page: Page, request: APIRequestContext,
  run: (f: { boards: BoardFactory; board: { id: string; name: string }; stage: { id: string; name: string } }) => Promise<void>) {
  await page.goto('/projects', { waitUntil: 'domcontentloaded' });
  await withBoardFactory(page, request, async boards => {
    const board = await boards.board();
    await run({ boards, board, stage: await boards.stage(board.id) });
  }, 'INICIO');
}

test.beforeEach(async ({ page }, info) => {
  mkdirSync(directory, { recursive: true });
  await page.setViewportSize(info.project.name.includes('mobile') ? { width: 390, height: 844 } : { width: 1440, height: 900 });
});

test('Início mostra Meu Tempo sem clique, ajusta o dia e para o cronômetro', async ({ page, request }, info) => {
  await withTimeFactory(page, request, async f => {
    const date = todayInBrazil();
    const task = await f.task();
    await f.manual(task.id, `${date}T00:00:00-03:00`, `${date}T00:01:00-03:00`);
    await page.goto('/home', { waitUntil: 'domcontentloaded' });

    const panel = myTime(page);
    await expect(panel).toContainText('de 8h00');
    await expect(panel.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '0h01 de 8h00');
    await expect(panel.getByRole('group', { name: 'Cronômetro' })).toHaveText('Nenhum cronômetro em andamento.');
    await panel.getByRole('button', { name: 'Dias da semana' }).click();
    await expect(panel.getByRole('list', { name: 'Horas por dia da semana' }).getByRole('button')).toHaveCount(7);
    // Sem favorito nem uso, o Início orienta a escolher o quadro.
    await expect(page.getByRole('combobox', { name: 'Quadro favorito' })).toBeVisible();

    const today = panel.getByRole('button', { name: new RegExp(`^Ajustar \\S+ ${dayLabel(date)}: `) });
    await expect(today).toHaveAttribute('aria-current', 'date');
    await today.click();
    const dialog = page.getByRole('dialog', { name: /^Ajustar: / });
    await expect(dialog).toContainText(task.title);
    await dialog.getByRole('combobox', { name: 'Tarefa' }).selectOption(task.id);
    await dialog.getByRole('spinbutton', { name: 'Minutos a adicionar' }).fill('30');
    const created = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname.toLowerCase() === '/api/timeentries/manual');
    await dialog.getByRole('button', { name: 'Adicionar', exact: true }).click();
    expect((await created).status()).toBe(201);
    await expect(dialog).toBeHidden();
    await expect(panel.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '0h31 de 8h00');

    await f.start(task.id);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const timer = panel.getByRole('group', { name: 'Cronômetro' });
    await expect(timer).toContainText(task.title);
    await timer.getByRole('button', { name: 'Parar cronômetro' }).click();
    await expect(timer).toHaveText('Nenhum cronômetro em andamento.');
    expect((await f.api('/api/TimeEntries/running')).status()).toBe(204);

    await panel.getByRole('button', { name: 'Ver semana' }).click();
    await expect(page.getByRole('dialog', { name: 'Meu Tempo' })).toContainText('Total da semana');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Meu Tempo' })).toBeHidden();

    // Atalho pelo menu da conta, em qualquer tela.
    await page.goto('/projects', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Menu da conta' }).click();
    await page.getByRole('menuitem', { name: 'Meu Tempo' }).click();
    await expect(page.getByRole('dialog', { name: 'Meu Tempo' })).toContainText('Total da semana');
    await page.screenshot({ path: `${directory}/my-time-dialog-${info.project.name}.png`, scale: 'css' });
  });
});

test('quadro mais usado e quadro favorito aparecem no Início e abrem o card', async ({ page, request }, info) => {
  await withOwnBoard(page, request, async f => {
    const task = await f.boards.item(f.board.id, f.stage.id);
    const people = await f.boards.get<Array<{ id: string; displayName: string }>>(`/api/Users/assignable?projectId=${f.boards.projectId}`);
    const person = people.find(value => value.id === f.boards.actorId)!.displayName;
    const other = await f.boards.board();
    await f.boards.stage(other.id);

    // Abrir o quadro conta como uso: sem favorito, é ele que aparece.
    await page.goto(`/boards/${f.board.id}`, { waitUntil: 'domcontentloaded' });
    const star = page.getByRole('button', { name: 'Quadro favorito' });
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await page.goto('/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('region', { name: f.board.name, exact: true })).toContainText('Quadro que você mais usa');

    await page.goto(`/boards/${other.id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByLabel('Selecionar quadro')).toHaveValue(other.id);
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('region', { name: other.name, exact: true })).toContainText('Quadro favorito');

    // Um favorito por pessoa: marcar outro substitui.
    await page.goto(`/boards/${f.board.id}`, { waitUntil: 'domcontentloaded' });
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: `${directory}/kanban-star-${info.project.name}.png`, scale: 'css' });
    await page.goto('/home', { waitUntil: 'domcontentloaded' });
    const board = page.getByRole('region', { name: f.board.name, exact: true });
    await expect(board).toContainText('Quadro favorito');
    const column = board.getByRole('region', { name: `Coluna ${f.stage.name}`, exact: true });
    const card = column.getByRole('button', { name: new RegExp(task.title) });
    await expect(card).toContainText(person);
    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: `${directory}/home-${info.project.name}.png`, scale: 'css', fullPage: true });

    await card.click();
    const drawer = page.locator(`[role="dialog"][aria-describedby="task-description-${task.id}"]`);
    await expect(drawer).toContainText(task.title);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();

    await board.getByRole('link', { name: 'Abrir quadro' }).click();
    await expect(page).toHaveURL(new RegExp(`/boards/${f.board.id}$`));
    await expect(page.getByLabel('Selecionar quadro')).toHaveValue(f.board.id);

    // Favorito fora do alcance (arquivado, excluído ou sem acesso) não quebra a tela.
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find(name => name.startsWith('prisma_workspace_board_preferences:'))!;
      const value = JSON.parse(localStorage.getItem(key)!);
      localStorage.setItem(key, JSON.stringify({ ...value, favoriteBoardId: crypto.randomUUID?.() ?? 'quadro-inexistente' }));
    });
    await page.goto('/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Seu quadro favorito não está disponível/)).toBeVisible();
    await expect(myTime(page)).toContainText('de 8h00');
    await page.getByRole('button', { name: 'Desmarcar favorito' }).click();
    await expect(page.getByText(/Seu quadro favorito não está disponível/)).toBeHidden();
    await expect(page.getByRole('region', { name: f.board.name, exact: true })).toContainText('Quadro que você mais usa');
  });
});

test('novo card do quadro nasce na sprint escolhida e o servidor recusa sprint inválida', async ({ page, request }, info) => {
  test.slow();
  await withOwnBoard(page, request, async f => {
    const projectId = f.boards.projectId;
    const sprint = async (project: string, label: string, start: number, end: number) => {
      const name = f.boards.name(label);
      const response = await f.boards.api(`/api/projects/${project}/sprints`, 'POST', { name, startDate: utcDay(start), endDate: utcDay(end) });
      expect(response.ok()).toBe(true);
      const sprints = await f.boards.get<Array<{ id: string; name: string }>>(`/api/projects/${project}/sprints`);
      return sprints.find(value => value.name === name)!;
    };
    const active = await sprint(projectId, 'sprint ativa', -2, 10);
    const planned = await sprint(projectId, 'sprint planejada', 20, 30);
    const expired = await sprint(projectId, 'sprint vencida', -30, -20);

    await page.goto(`/boards/${f.board.id}`, { waitUntil: 'domcontentloaded' });
    const column = page.locator(`[data-stage-id="${f.stage.id}"]`);
    const createCard = async (label: string, sprintId?: string) => {
      const title = f.boards.name(label);
      await column.getByRole('button', { name: 'Novo Card', exact: true }).click();
      await page.getByPlaceholder('Título do Card', { exact: true }).fill(title);
      await page.getByRole('combobox', { name: 'Responsável principal da nova tarefa', exact: true }).selectOption(f.boards.actorId);
      const select = page.getByRole('combobox', { name: 'Sprint', exact: true });
      await expect(select.getByRole('option')).toHaveText([
        'Product Backlog', `${active.name} (ativa)`, `${planned.name} (planejada)`,
      ]);
      await expect(select).toHaveValue('');
      if (sprintId) await select.selectOption(sprintId);
      await page.screenshot({ path: `${directory}/new-card-sprint-${info.project.name}.png`, scale: 'css' });
      const saving = page.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname.toLowerCase() === '/api/workitems');
      await page.getByRole('button', { name: 'Criar Card', exact: true }).click();
      const saved = await saving;
      expect(saved.status()).toBe(201);
      await expect(column.getByText(title)).toBeVisible();
      return await saved.json() as string;
    };
    const planning = async (id: string) => (await f.boards.get<{ sprintId: string | null }>(`/api/WorkItems/${id}`)).sprintId ?? null;

    // Escolha explícita prevalece sobre a única sprint ativa do projeto.
    const inPlanned = await createCard('card planejado', planned.id);
    const inBacklog = await createCard('card sem sprint');
    expect(await planning(inPlanned)).toBe(planned.id);
    expect(await planning(inBacklog)).toBeNull();

    const refuse = async (sprintId: string) => {
      const response = await f.boards.api('/api/WorkItems', 'POST', {
        boardId: f.board.id, stageId: f.stage.id, title: f.boards.name('recusado'), responsibleId: f.boards.actorId,
        priority: 1, position: 100, sprintId,
      });
      return response.status();
    };
    expect(await refuse(expired.id)).toBe(400);
    expect(await refuse('00000000-0000-4000-8000-000000000001')).toBe(404);
    const foreign = await f.boards.api('/api/projects', 'POST', { name: f.boards.name('outro projeto'), nature: 1, workType: 1 });
    expect(foreign.status()).toBe(201);
    const foreignId: string = await foreign.json();
    try { expect(await refuse((await sprint(foreignId, 'sprint alheia', -2, 10)).id)).toBe(400); }
    finally { expect((await f.boards.api(`/api/projects/${foreignId}/archive`, 'POST')).status()).toBe(204); }
  });
});
