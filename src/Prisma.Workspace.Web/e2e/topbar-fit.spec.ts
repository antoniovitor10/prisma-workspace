import { test, expect } from './fixtures/test';
import { withBoardFactory } from './fixtures/boards';

// Dentro de um projeto o menu lateral ocupa parte da largura: a barra do topo precisa caber no que sobra,
// inclusive com seletor de organização e cronômetro.
test('barra do topo cabe na tela com duas organizações e cronômetro ligado', async ({ page, request, authenticatedGoto }, info) => {
  test.skip(info.project.name.includes('mobile'), 'No celular a navegação vira menu.');
  test.setTimeout(60_000);
  await authenticatedGoto('/projects');
  await withBoardFactory(page, request, async f => {
    const board = await f.board();
    const item = await f.item(board.id, (await f.stage(board.id)).id);
    const fits = async (label: string) => {
      for (const path of ['/projects', `/projects/${f.projectId}/backlog`]) {
        await page.goto(path);
        await expect(page.getByRole('button', { name: 'Menu da conta' })).toBeVisible();
        if (label.includes('organização')) await expect(page.getByLabel('Selecionar organização')).toBeVisible();
        if (label.includes('cronômetro')) await expect(page.getByTitle('Parar apontamento')).toBeVisible();
        for (const width of [1024, 1280, 1366, 1440, 1536, 1600, 1920]) {
          await page.setViewportSize({ width, height: 900 });
          // Mede a própria barra: a rolagem da página pode esconder o que sobra.
          await expect.poll(() => page.locator('header').first().evaluate(bar => bar.scrollWidth - bar.clientWidth),
            { message: `${label} ${path} ${width}` }).toBeLessThanOrEqual(0);
        }
      }
    };
    await fits('simples');
    await page.route('**/api/organizations', async route => {
      const response = await route.fetch();
      const list = await response.json();
      await route.fulfill({ response, json: [...list, { ...list[0], id: '11111111-1111-1111-1111-111111111111', name: 'Organização com nome bem comprido' }] });
    });
    await fits('organização');
    expect((await f.api('/api/TimeEntries/start', 'POST', { workItemId: item.id })).ok()).toBe(true);
    try { await fits('organização e cronômetro'); }
    finally { await f.api('/api/TimeEntries/stop', 'POST', { workItemId: item.id }); }
  }, 'Topo');
});
