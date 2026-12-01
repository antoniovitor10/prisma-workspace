import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from './fixtures/functional';
import { withBoardFactory } from './fixtures/boards';
import { withTimeFactory } from './fixtures/time';

test.use({ timezoneId: 'America/Sao_Paulo' });

const directory = resolve('../../.runlogs/painel/screenshots');
const isMobile = (info: TestInfo) => info.project.name.includes('mobile');
const sizes = (info: TestInfo) => isMobile(info)
  ? [{ width: 390, height: 844 }]
  : [{ width: 1440, height: 900 }, { width: 1366, height: 768 }];
const todayInBrazil = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

test.beforeEach(async ({ page }, info) => {
  mkdirSync(directory, { recursive: true });
  await page.setViewportSize(sizes(info)[0]);
});

async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** Captura nas larguras do projeto, em tema claro e escuro; `prepare` deixa a tela pronta depois de recarregar. */
async function capture(page: Page, info: TestInfo, name: string, prepare: () => Promise<unknown>, fullPage = false) {
  for (const size of sizes(info)) for (const mode of ['light', 'dark']) {
    await page.setViewportSize(size);
    await page.evaluate(value => localStorage.setItem('prisma-theme', value), mode);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await prepare();
    await expect(page.getByText(/^(Organizando suas|Carregando)/)).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: `${directory}/${name}-${size.width}-${mode}.png`, scale: 'css', fullPage, animations: 'disabled' });
  }
  await page.setViewportSize(sizes(info)[0]);
}

test('Meu Tempo é uma faixa discreta e os dias abrem sob demanda', async ({ page, request }, info) => {
  test.slow();
  await withTimeFactory(page, request, async f => {
    const date = todayInBrazil();
    const task = await f.task();
    await f.manual(task.id, `${date}T00:00:00-03:00`, `${date}T00:01:00-03:00`);
    await page.goto('/home', { waitUntil: 'domcontentloaded' });
    const panel = page.getByRole('region', { name: 'Meu Tempo', exact: true });
    const toggle = panel.getByRole('button', { name: 'Dias da semana' });
    const days = panel.getByRole('list', { name: 'Horas por dia da semana' });

    await expect(panel).toContainText('Hoje 0h01 de 8h00 (0%)');
    await expect(panel).toContainText('Semana 0h01');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(days).toBeHidden();
    expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(isMobile(info) ? 130 : 64);
    await capture(page, info, 'tempo-recolhido', () => expect(panel).toContainText('Semana 0h01'));

    // Aberto por teclado, com ajuste do dia; recarregar mantém aberto.
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(days.getByRole('button')).toHaveCount(7);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(days.getByRole('button')).toHaveCount(7);
    const today = days.locator('[aria-current="date"]');
    await today.click();
    await expect(page.getByRole('dialog', { name: /^Ajustar: / })).toContainText(task.title);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: /^Ajustar: / })).toBeHidden();

    // Cronômetro em andamento na mesma faixa.
    await f.start(task.id);
    await capture(page, info, 'tempo-aberto-cronometro', () => expect(panel.getByRole('button', { name: 'Parar cronômetro' })).toBeVisible());
    await toggle.click();
    await expect(days).toBeHidden();
    if (!isMobile(info)) expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(64);
    await panel.getByRole('button', { name: 'Parar cronômetro' }).click();
    await expect(panel.getByRole('group', { name: 'Cronômetro' })).toHaveText('Nenhum cronômetro em andamento.');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});

test('a pessoa escolhe os blocos e a ordem do próprio painel', async ({ page }, info) => {
  test.slow();
  await page.goto('/home', { waitUntil: 'domcontentloaded' });
  const open = page.getByRole('button', { name: 'Personalizar painel' });
  const dialog = page.getByRole('dialog', { name: 'Personalizar painel' });
  const block = (name: string) => dialog.getByRole('checkbox', { name, exact: true });
  const heading = (name: string) => page.locator('main').getByRole('heading', { name, exact: true });
  const top = async (locator: Locator) => (await locator.boundingBox())!.y;
  const names = ['Meu Tempo', 'Seu quadro', 'Resumo', 'Sua prioridade agora', 'Projetos recentes', 'Acesso rápido'];

  await expect(heading('Sua prioridade agora')).toBeVisible();
  await capture(page, info, 'painel-padrao', () => expect(heading('Sua prioridade agora')).toBeVisible(), true);
  await open.click();
  await expect(dialog).toBeVisible();
  await capture(page, info, 'painel-dialogo', async () => { await open.click(); await expect(dialog).toBeVisible(); });

  // Desligar e reordenar; tudo pelo teclado.
  await block('Meu Tempo').focus();
  await page.keyboard.press('Space');
  await expect(block('Meu Tempo')).not.toBeChecked();
  const up = dialog.getByRole('button', { name: 'Subir Acesso rápido' });
  await up.focus();
  for (let step = 0; step < 5; step++) await page.keyboard.press('Enter');
  await expect(up).toBeFocused();
  await expect(up).toHaveAttribute('aria-disabled', 'true');
  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await expect(dialog).toBeHidden();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(heading('Acesso rápido')).toBeVisible();
  await expect(heading('Meu Tempo')).toHaveCount(0);
  expect(await top(heading('Acesso rápido'))).toBeLessThan(await top(heading('Sua prioridade agora')));
  await capture(page, info, 'painel-reordenado', () => expect(heading('Acesso rápido')).toBeVisible(), true);

  // Outra combinação: lateral, prioridade, lateral.
  await open.click();
  for (let step = 0; step < 5; step++) await dialog.getByRole('button', { name: 'Descer Acesso rápido' }).click();
  await dialog.getByRole('button', { name: 'Subir Projetos recentes' }).click();
  await block('Seu quadro').uncheck();
  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await capture(page, info, 'painel-tres-colunas', () => expect(heading('Acesso rápido')).toBeVisible(), true);

  // Tudo desligado: o botão continua alcançável.
  await open.click();
  for (const name of names) await block(name).uncheck();
  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.getByText(/Seu painel está sem blocos/)).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Seu painel está sem blocos/)).toBeVisible();
  await capture(page, info, 'painel-vazio', () => expect(page.getByText(/Seu painel está sem blocos/)).toBeVisible());

  await open.click();
  await dialog.getByRole('button', { name: 'Restaurar padrão' }).click();
  for (const name of names) await expect(block(name)).toBeChecked();
  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await expect(heading('Meu Tempo')).toBeVisible();
  expect(await top(heading('Meu Tempo'))).toBeLessThan(await top(heading('Sua prioridade agora')));
});

test('troca o quadro do Início por abas e por busca sem mudar o favorito', async ({ page, request }, info) => {
  test.slow();
  await page.goto('/projects', { waitUntil: 'domcontentloaded' });
  await withBoardFactory(page, request, async boards => {
    const favorite = await boards.board();
    await boards.item(favorite.id, (await boards.stage(favorite.id)).id);
    const others = [];
    for (let index = 0; index < 5; index++) others.push(await boards.board());
    const [second] = others;
    await boards.item(second.id, (await boards.stage(second.id)).id);

    await page.goto(`/boards/${favorite.id}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Quadro favorito' }).click();
    await page.goto(`/boards/${second.id}`, { waitUntil: 'domcontentloaded' });
    // O uso só conta depois que o quadro carrega.
    await expect.poll(() => page.evaluate(() => JSON.stringify({ ...localStorage }))).toContain(second.id);
    await page.goto('/home', { waitUntil: 'domcontentloaded' });

    const region = (name: string) => page.getByRole('region', { name, exact: true });
    const tabs = page.getByRole('tablist', { name: 'Trocar quadro' });
    const tab = (name: string) => tabs.getByRole('tab', { name: new RegExp(name) });
    const star = page.getByRole('button', { name: 'Quadro favorito' });
    await expect(region(favorite.name)).toContainText('Quadro favorito');
    await expect(tabs.getByRole('tab')).toHaveCount(4);
    await expect(tabs.getByRole('tab').first()).toContainText(favorite.name);
    await expect(tabs.getByRole('tab').first()).toContainText('(favorito)');
    await expect(tabs.getByRole('tab').nth(1)).toContainText(second.name);
    // O projeto aparece na aba: distingue quadros com o mesmo nome.
    await expect(tab(second.name)).toContainText('PAINEL projeto');

    // Um clique troca; o favorito fica.
    await tab(second.name).click();
    await expect(region(second.name)).toBeVisible();
    await expect(tab(second.name)).toHaveAttribute('aria-selected', 'true');
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await expect(tabs.getByRole('tab').first()).toContainText(favorite.name);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(region(second.name)).toBeVisible();
    await expect(tabs.getByRole('tab').first()).toContainText('(favorito)');

    // Teclado: setas levam o foco, Enter troca.
    await tab(second.name).focus();
    await page.keyboard.press('Home');
    await expect(tab(favorite.name)).toBeFocused();
    await expect(region(second.name)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(region(favorite.name)).toBeVisible();
    await expect(star).toHaveAttribute('aria-pressed', 'true');

    // Outros quadros, com busca; o escolhido entra nas abas.
    const inTabs = (await tabs.getByRole('tab').allTextContents()).join('\n');
    const hidden = others.find(board => !inTabs.includes(board.name))!;
    const dialog = page.getByRole('dialog', { name: 'Outros quadros' });
    await page.getByRole('button', { name: 'Outros quadros' }).click();
    await expect(dialog.getByRole('button', { name: hidden.name })).toBeAttached();
    await capture(page, info, 'quadro-outros', async () => {
      await page.getByRole('button', { name: 'Outros quadros' }).click();
      await expect(dialog).toBeVisible();
    });
    await dialog.getByRole('searchbox', { name: 'Buscar quadro ou projeto' }).fill(hidden.name);
    await dialog.getByRole('button', { name: hidden.name }).click();
    await expect(dialog).toBeHidden();
    await expect(region(hidden.name)).toBeVisible();
    await expect(tab(hidden.name)).toHaveAttribute('aria-selected', 'true');
    await tab(favorite.name).click();
    await expect(region(favorite.name)).toBeVisible();
    await expect(tab(hidden.name)).toHaveCount(1);
    await tab(hidden.name).click();

    // Só a faixa das abas rola; a aba em exibição fica à vista.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(region(hidden.name)).toBeVisible();
    await expect(tab(hidden.name)).toBeInViewport({ ratio: 0.9 });
    await expectNoHorizontalScroll(page);
    await tab(second.name).click();
    await expect(region(second.name)).toBeVisible();
    await capture(page, info, 'quadro-abas', () => expect(region(second.name)).toBeVisible(), true);

    // A estrela marca o quadro exibido.
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect(tabs.getByRole('tab').first()).toContainText(second.name);
  }, 'PAINEL');
});

test('Novo Card fica à vista com a coluna cheia e o arraste continua funcionando', async ({ page, request }, info) => {
  test.slow();
  await page.goto('/projects', { waitUntil: 'domcontentloaded' });
  await withBoardFactory(page, request, async boards => {
    const board = await boards.board();
    const stages = await boards.get<Array<{ id: string; name: string }>>(`/api/Stages/board/${board.id}`);
    expect(stages.length).toBeGreaterThanOrEqual(2);
    const [from, to] = stages;
    for (let index = 0; index < 40; index++) await boards.item(board.id, from.id, { title: `Tarefa ${String(index).padStart(2, '0')}` });

    await page.goto(`/boards/${board.id}`, { waitUntil: 'domcontentloaded' });
    const column = page.locator(`[data-stage-id="${from.id}"]`);
    const list = column.locator('[data-card-list]');
    const button = column.getByRole('button', { name: 'Novo Card', exact: true });
    await expect(column.getByRole('checkbox')).toHaveCount(40);

    // Sem rolar a coluna: o botão está dentro dela e na tela. Rolar a lista não o tira do lugar.
    await column.evaluate(element => element.scrollIntoView({ block: 'end' }));
    expect(await list.evaluate(element => element.scrollHeight > element.clientHeight && element.scrollTop === 0)).toBe(true);
    await expect(button).toBeInViewport({ ratio: 1 });
    const before = (await button.boundingBox())!;
    const bounds = (await column.boundingBox())!;
    expect(before.y).toBeGreaterThanOrEqual(bounds.y);
    expect(before.y + before.height).toBeLessThanOrEqual(bounds.y + bounds.height);
    await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await expect(column.getByRole('checkbox').last()).toBeInViewport();
    await expect(button).toBeInViewport({ ratio: 1 });
    expect((await button.boundingBox())!.y).toBeCloseTo(before.y, 0);
    await capture(page, info, 'kanban-novo-card', async () => {
      await expect(column.getByRole('checkbox')).toHaveCount(40);
      await column.evaluate(element => element.scrollIntoView({ block: 'end' }));
      await list.evaluate(element => { element.scrollTop = element.scrollHeight / 2; });
    });

    // Cria com a lista rolada: o card novo entra no topo e fica à vista.
    await page.evaluate(() => localStorage.setItem('prisma-theme', 'light'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(column.getByRole('checkbox')).toHaveCount(40);
    await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
    const title = boards.name('card novo');
    await button.click();
    await page.getByPlaceholder('Título do Card', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: 'Responsável principal da nova tarefa', exact: true }).selectOption(boards.actorId);
    const saving = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname.toLowerCase() === '/api/workitems');
    await page.getByRole('button', { name: 'Criar Card', exact: true }).click();
    expect((await saving).status()).toBe(201);
    await expect(column.getByRole('checkbox').first()).toHaveAttribute('aria-label', new RegExp(title));
    await expect(column.getByText(title)).toBeInViewport();

    // Arrasta o card novo para a coluna vizinha, vazia.
    const target = page.locator(`[data-stage-id="${to.id}"]`);
    await expect(target.getByRole('checkbox')).toHaveCount(0);
    const card = column.getByRole('heading', { name: new RegExp(title) });
    await card.evaluate(element => element.scrollIntoView({ block: 'center' }));
    const handle = (await card.boundingBox())!;
    const area = (await target.boundingBox())!;
    const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    const end = { x: (area.x + Math.min(area.x + area.width, page.viewportSize()!.width)) / 2, y: area.y + area.height / 2 };
    const moved = page.waitForResponse(response => response.request().method() !== 'GET'
      && /\/api\/workitems\/move$/i.test(response.url()));
    if (isMobile(info)) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
      for (let step = 1; step <= 8; step++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
        x: start.x + (end.x - start.x) * step / 8, y: start.y + (end.y - start.y) * step / 8, id: 1,
      }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 10 });
      await page.mouse.up();
    }
    expect((await moved).ok()).toBe(true);
    await expect(target.getByText(title)).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(target.getByText(title)).toBeVisible();
    await expect(column.getByRole('checkbox')).toHaveCount(40);
    await expect(target.getByRole('button', { name: 'Novo Card', exact: true })).toBeVisible();
  }, 'PAINEL');
});
