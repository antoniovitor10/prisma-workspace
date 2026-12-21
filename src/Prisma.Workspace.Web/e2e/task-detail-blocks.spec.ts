import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from './fixtures/test';
import { withBoardFactory } from './fixtures/boards';

const dialog = (page: Page) => page.locator('[role="dialog"][aria-describedby^="task-description-"]');
const heading = (page: Page, name: string) => dialog(page).getByRole('heading', { name, level: 2, exact: true });
/** O bloco é a seção que tem o título como filho direto. */
const block = (page: Page, name: string) => heading(page, name).locator('..');
const viewport = (page: Page, info: TestInfo) =>
  page.setViewportSize(info.project.name.includes('mobile') ? { width: 390, height: 844 } : { width: 1440, height: 900 });

async function openTask(page: Page, projectId: string, id: string) {
  await page.goto(`/projects/${projectId}/backlog?item=${id}`, { waitUntil: 'domcontentloaded' });
  await expect(dialog(page)).toHaveAttribute('aria-describedby', `task-description-${id}`);
  await expect(heading(page, 'Dados principais')).toBeVisible();
}
async function saved(page: Page, path: string, action: () => Promise<unknown>) {
  const put = page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname.toLowerCase() === path.toLowerCase());
  const refreshed = page.waitForResponse(r => r.request().method() === 'GET' && /^\/api\/workitems\/[0-9a-f-]+$/i.test(new URL(r.url()).pathname));
  await action();
  expect((await put).status()).toBe(204);
  await (await refreshed).finished();
}
async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await dialog(page).evaluate(root => [root, ...Array.from(root.querySelectorAll('section'))]
    .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent?.slice(0, 40)))).toEqual([]);
}
/** Contraste WCAG entre a cor computada e o primeiro fundo opaco a partir do próprio elemento ou do bloco. */
const contrast = (target: Locator, property: 'color' | 'borderTopColor', against: 'self' | 'block') =>
  target.evaluate((el, { property, against }) => {
    const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.slice(0, 3).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    let node: Element | null = against === 'block' ? el.closest('section') : el;
    let background = [255, 255, 255];
    for (; node; node = node.parentElement) {
      const value = parse(getComputedStyle(node).backgroundColor);
      if (value.length === 3 || value[3] === 1) { background = value; break; }
    }
    const [a, b] = [luminance(parse(getComputedStyle(el)[property])), luminance(background)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  }, { property, against });

test('detalhe em blocos: cada assunto separado, edição de cada bloco persiste e sem rolagem lateral', async ({ page, request, authenticatedGoto }, info) => {
  await viewport(page, info);
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const board = await f.board(); const column = await f.stage(board.id);
    const field = await f.customField();
    const item = await f.item(board.id, column.id, { estimatedHours: 8 });
    const path = `/api/WorkItems/${item.id}`;
    await openTask(page, f.projectId, item.id);

    for (const name of ['Descrição', 'Critérios de aceite', 'Dados principais', 'Planejamento', 'Esforço', 'Responsáveis da tarefa',
      'Classificação', 'Dependências e bloqueios', 'Campos personalizados', 'Apontamento de horas', 'Páginas do wiki'])
      await expect(heading(page, name)).toBeVisible();
    // Blocos não se tocam: há espaço entre um e outro.
    const boxes = await Promise.all(['Descrição', 'Critérios de aceite', 'Dados principais'].map(name => block(page, name).boundingBox()));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y - (boxes[i - 1]!.y + boxes[i - 1]!.height)).toBeGreaterThanOrEqual(12);
    // Em 390 px, sempre uma coluna; em 1440, Planejamento e Esforço lado a lado e alinhados.
    const planning = (await block(page, 'Planejamento').boundingBox())!; const effort = (await block(page, 'Esforço').boundingBox())!;
    if (info.project.name.includes('mobile')) expect(effort.y).toBeGreaterThan(planning.y + planning.height);
    else expect([effort.y, effort.height].map(Math.round)).toEqual([planning.y, planning.height].map(Math.round));

    const heights = await dialog(page).locator('section label > input:not([role=combobox]):visible, section label > select:visible').evaluateAll(
      nodes => [...new Set(nodes.map(node => Math.round(node.getBoundingClientRect().height)))]);
    expect(heights).toEqual([44]);

    const editor = dialog(page).getByRole('textbox', { name: 'Descrição da tarefa', exact: true });
    await saved(page, path, async () => { await editor.fill('Descrição pelo bloco'); await editor.press('Tab'); });
    const criteria = block(page, 'Critérios de aceite').getByRole('textbox', { name: 'Critérios de aceite', exact: true });
    await saved(page, path, async () => { await criteria.fill('Cada assunto no seu bloco'); await criteria.blur(); });
    await saved(page, path, () => block(page, 'Dados principais').getByRole('combobox', { name: 'Prioridade', exact: true }).selectOption('2'));
    // Relativo a hoje: a tarefa em andamento já tem início hoje, e o prazo não pode ser anterior.
    const dueDate = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const due = block(page, 'Planejamento').getByLabel('Prazo', { exact: true });
    await saved(page, path, async () => { await due.fill(dueDate); await due.blur(); });
    const hours = block(page, 'Esforço').getByRole('spinbutton', { name: 'Horas previstas', exact: true });
    await saved(page, path, async () => { await hours.fill('12.5'); await hours.blur(); });
    const more = block(page, 'Esforço').getByRole('button', { name: /^Mais campos/ });
    if (await more.getAttribute('aria-expanded') === 'false') await more.click();
    const points = block(page, 'Esforço').getByRole('spinbutton', { name: 'Story points', exact: true });
    await saved(page, path, async () => { await points.fill('5'); await points.blur(); });
    const custom = block(page, 'Campos personalizados').getByLabel(field.name, { exact: true });
    await custom.fill('Portal');
    await saved(page, `${path}/custom-fields`, () => block(page, 'Campos personalizados').getByRole('button', { name: 'Salvar campos', exact: true }).click());

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(editor).toContainText('Descrição pelo bloco');
    await expect(criteria).toHaveValue('Cada assunto no seu bloco');
    await expect(block(page, 'Dados principais').getByRole('combobox', { name: 'Prioridade', exact: true })).toHaveValue('2');
    await expect(due).toHaveValue(dueDate);
    await expect(hours).toHaveValue('12.5');
    await expect(points).toHaveValue('5');
    await expect(custom).toHaveValue('Portal');
    await expect(block(page, 'Esforço').getByLabel('Horas realizadas', { exact: true })).toHaveValue('0,00 h');
    await noHorizontalScroll(page);

    // O fim do conteúdo aparece sem levar o cabeçalho da gaveta embora.
    await heading(page, 'Auditoria').evaluate(el => el.scrollIntoView());
    expect(await dialog(page).evaluate(el => el.scrollTop)).toBe(0);
    await expect(dialog(page).getByRole('button', { name: 'Fechar modal', exact: true })).toBeInViewport();
  }, 'Detalhe');
});

for (const theme of ['light', 'dark'] as const)
  test(`detalhe em blocos: rótulo e contorno legíveis no tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({ page, request, authenticatedGoto }, info) => {
    await viewport(page, info);
    await authenticatedGoto('/projects');
    await withBoardFactory(page, request, async f => {
      const board = await f.board(); const column = await f.stage(board.id); const item = await f.item(board.id, column.id);
      await page.evaluate(mode => localStorage.setItem('prisma-theme', mode), theme);
      await openTask(page, f.projectId, item.id);
      const controls = [
        block(page, 'Critérios de aceite').getByRole('textbox', { name: 'Critérios de aceite', exact: true }),
        block(page, 'Dados principais').getByRole('combobox', { name: 'Prioridade', exact: true }),
        block(page, 'Planejamento').getByLabel('Prazo', { exact: true }),
        block(page, 'Esforço').getByRole('spinbutton', { name: 'Horas previstas', exact: true }),
      ];
      for (const control of controls) {
        for (const against of ['self', 'block'] as const) expect(await contrast(control, 'borderTopColor', against)).toBeGreaterThanOrEqual(3);
        expect(await contrast(control, 'color', 'self')).toBeGreaterThanOrEqual(4.5);
      }
      for (const name of ['Prazo', 'Horas previstas', 'Horas realizadas'])
        expect(await contrast(dialog(page).locator('label').filter({ hasText: name }).first(), 'color', 'block')).toBeGreaterThanOrEqual(4.5);
      // Somente leitura não parece campo editável; foco muda a cor do contorno.
      const realized = block(page, 'Esforço').getByLabel('Horas realizadas', { exact: true });
      expect(await realized.evaluate(el => getComputedStyle(el).borderTopStyle)).toBe('dashed');
      const resting = await controls[3].evaluate(el => getComputedStyle(el).borderTopColor);
      await controls[3].focus();
      await expect.poll(() => controls[3].evaluate(el => getComputedStyle(el).borderTopColor)).not.toBe(resting);
      await expect.poll(() => contrast(controls[3], 'borderTopColor', 'self')).toBeGreaterThanOrEqual(4.5);
      await heading(page, 'Dados principais').scrollIntoViewIfNeeded();
      const directory = resolve('../../.runlogs/detalhe/screenshots'); mkdirSync(directory, { recursive: true });
      await page.screenshot({ path: `${directory}/e2e-${theme}-${info.project.name}.png`, scale: 'css' });
    }, 'Detalhe');
  });

test('aba Subtarefas oferece só o que a API aceita e as recusas aparecem na gaveta', async ({ page, request, authenticatedGoto }, info) => {
  await viewport(page, info);
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const board = await f.board(); const column = await f.stage(board.id);
    const story = await f.item(board.id, column.id, { kind: 3 });
    const bug = await f.item(board.id, column.id, { kind: 4 });
    await openTask(page, f.projectId, bug.id);
    await dialog(page).getByRole('button', { name: 'Subtarefas', exact: true }).click();
    await expect(dialog(page).getByText('Bug não aceita subtarefas. Use o checklist para os passos.')).toBeVisible();
    await expect(dialog(page).getByPlaceholder('Nova subtarefa (somente título)')).toHaveCount(0);

    await openTask(page, f.projectId, story.id);
    const follow = dialog(page).getByTitle('Seguir tarefa', { exact: true });
    await expect(follow).toBeVisible();
    await page.route(`**/api/WorkItems/${story.id}/following`, route => route.fulfill({ status: 403, contentType: 'application/problem+json',
      body: JSON.stringify({ title: 'Acesso negado', detail: 'Você não pode seguir esta tarefa.', status: 403 }) }));
    await follow.click();
    await expect(dialog(page).getByRole('alert')).toContainText('Você não pode seguir esta tarefa.');
    await expect(follow).toBeVisible();

    await dialog(page).getByRole('button', { name: 'Subtarefas', exact: true }).click();
    const kind = dialog(page).getByRole('combobox', { name: 'Tipo da subtarefa', exact: true });
    await expect(kind.locator('option')).toHaveText(['Tarefa']);
    const title = dialog(page).getByPlaceholder('Nova subtarefa (somente título)');
    await title.fill(f.name('filha'));
    const typed = await title.inputValue();
    await dialog(page).getByLabel('Responsável da subtarefa', { exact: true }).selectOption(f.actorId);
    const add = dialog(page).getByRole('button', { name: 'Adicionar', exact: true });
    const refuse = (url: URL) => url.pathname.toLowerCase() === '/api/workitems';
    await page.route(refuse, route => route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/problem+json',
      body: JSON.stringify({ title: 'Regra', detail: 'Escolha outro responsável.', status: 400 }) }) : route.fallback());
    await add.click();
    await expect(dialog(page).getByRole('alert')).toContainText('Escolha outro responsável.');
    await expect(title).toHaveValue(typed);
    await page.unroute(refuse);

    const created = page.waitForResponse(r => r.request().method() === 'POST' && refuse(new URL(r.url())));
    await add.click();
    const response = await created; expect(response.status()).toBe(201);
    const id: string = await response.json();
    await expect(dialog(page)).toHaveAttribute('aria-describedby', `task-description-${id}`);
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    expect(await f.get(`/api/WorkItems/${id}`)).toMatchObject({ kind: 5, parentId: story.id });
  }, 'Detalhe');
});
