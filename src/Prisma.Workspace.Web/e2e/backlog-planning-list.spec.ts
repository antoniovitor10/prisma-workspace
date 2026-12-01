import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from './fixtures/test';
import { withBoardFactory, type BoardFactory, type BoardStage } from './fixtures/boards';

const isoMais = (dias: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

async function sprint(f: BoardFactory, name: string) {
  const response = await f.api(`/api/projects/${f.projectId}/sprints`, 'POST',
    { name, startDate: isoMais(-2), endDate: isoMais(12) });
  expect(response.ok(), await response.text()).toBe(true);
}

const viewport = (page: Page, info: TestInfo) => page.setViewportSize(info.project.name.includes('mobile')
  ? { width: 390, height: 844 } : { width: 1440, height: 900 });

test('Runrun 52371: sprint e Product backlog numa lista única, com arraste entre as seções',
  async ({ page, request, authenticatedGoto }, info) => {
    await viewport(page, info);
    await authenticatedGoto('/projects');
    await withBoardFactory(page, request, async f => {
      const board = await f.board();
      const stages = await f.get<BoardStage[]>(`/api/Stages/board/${board.id}`);
      const todo = stages.find(stage => stage.category === 1)!;
      const item = await f.item(board.id, todo.id, { kind: 5 });
      await f.item(board.id, todo.id, { kind: 5 });
      await sprint(f, 'Sprint lista');

      await page.goto(`/projects/${f.projectId}/backlog`);
      const sprintSection = page.getByRole('region', { name: 'Sprint lista', exact: true });
      const backlogSection = page.getByRole('region', { name: 'Product backlog', exact: true });
      const title = { name: `Título de ${item.title}`, exact: true };
      await expect(backlogSection.getByRole('textbox', title)).toBeVisible();
      const [above, below] = [await sprintSection.boundingBox(), await backlogSection.boundingBox()];
      expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y + 1);
      expect(Math.abs(above!.width - below!.width)).toBeLessThanOrEqual(1);

      // O mouse só alcança o que está na tela: sem rolar, a alça fica fora conforme a altura do texto acima.
      const grip = backlogSection.getByRole('button', { name: `Mover ${item.title}`, exact: true });
      await grip.evaluate(element => element.scrollIntoView({ block: 'center' }));
      const handle = (await grip.boundingBox())!;
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2, handle.y - 12, { steps: 4 });
      const target = (await sprintSection.boundingBox())!;
      await page.mouse.move(target.x + target.width / 3, target.y + target.height - 24, { steps: 10 });
      // A tela move antes de gravar: recarregar só depois da resposta da API.
      const planned = page.waitForResponse(response => response.request().method() !== 'GET'
        && response.url().includes(`/api/projects/${f.projectId}/backlog/sprint`));
      await page.mouse.up();
      expect((await planned).ok()).toBe(true);

      await expect(sprintSection.getByRole('textbox', title)).toBeVisible();
      await expect(backlogSection.getByRole('textbox', title)).toHaveCount(0);
      await page.reload();
      await expect(sprintSection.getByRole('textbox', title)).toBeVisible();

      const dir = resolve('../../.runlogs/oficina/screenshots');
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: `${dir}/backlog-lista-unica-${info.project.name}.png`, scale: 'css' });

      await page.getByRole('button', { name: 'Recolher sprint', exact: true }).click();
      await expect(sprintSection.getByRole('textbox', title)).toHaveCount(0);
      await page.getByRole('button', { name: 'Expandir sprint', exact: true }).click();
      await expect(sprintSection.getByRole('textbox', title)).toBeVisible();
    }, 'Backlog lista');
  });

test('Runrun 50610: card que sai do backlog entra na sprint ativa única e sai do Product backlog',
  async ({ page, request, authenticatedGoto }, info) => {
    await viewport(page, info);
    await authenticatedGoto('/projects');
    await withBoardFactory(page, request, async f => {
      const board = await f.board();
      const stages = await f.get<BoardStage[]>(`/api/Stages/board/${board.id}`);
      const todo = stages.find(stage => stage.category === 1)!;
      const doing = stages.find(stage => stage.category === 3)!;
      const item = await f.item(board.id, todo.id, { kind: 5 });
      await sprint(f, 'Sprint automática');

      await page.goto(`/projects/${f.projectId}/backlog`);
      const title = { name: `Título de ${item.title}`, exact: true };
      await expect(page.getByRole('region', { name: 'Product backlog', exact: true }).getByRole('textbox', title)).toBeVisible();

      await page.goto(`/boards/${board.id}`);
      await page.getByRole('button', { name: 'Lista', exact: true }).click();
      await page.getByRole('row').filter({ hasText: item.title }).first().click();
      const drawer = page.getByRole('dialog');
      await drawer.getByRole('combobox', { name: 'Status' }).selectOption({ label: doing.name });
      await expect.poll(async () => (await f.get<{ stageId: string }>(`/api/WorkItems/${item.id}`)).stageId).toBe(doing.id);

      await page.goto(`/projects/${f.projectId}/backlog`);
      await expect(page.getByRole('region', { name: 'Sprint automática', exact: true }).getByRole('textbox', title)).toBeVisible();
      await expect(page.getByRole('region', { name: 'Product backlog', exact: true }).getByRole('textbox', title)).toHaveCount(0);
    }, 'Sprint automática');
  });

test('Runrun 50577: horas de projeto arquivado saem de Meu Tempo e voltam ao restaurar',
  async ({ page, request, authenticatedGoto }) => {
    await authenticatedGoto('/projects');
    await withBoardFactory(page, request, async f => {
      const board = await f.board();
      const stages = await f.get<BoardStage[]>(`/api/Stages/board/${board.id}`);
      const item = await f.item(board.id, stages[0].id, { kind: 5 });
      // Pessoa própria: a conta E2E repete este horário em cada dispositivo e horas sobrepostas são recusadas.
      const person = await f.member();
      const start = new Date('2026-03-10T09:00:00-03:00');
      const created = await f.api('/api/TimeEntries/manual', 'POST', {
        workItemId: item.id, startedAt: start.toISOString(), endedAt: new Date(start.getTime() + 3_600_000).toISOString(),
      }, person);
      expect(created.ok(), await created.text()).toBe(true);
      const mine = async () => {
        const response = await f.api('/api/me/time/daily-by-task?date=2026-03-10', 'GET', undefined, person);
        expect(response.status()).toBe(200);
        return (await response.json() as Array<{ workItemId: string }>).some(entry => entry.workItemId === item.id);
      };

      expect(await mine()).toBe(true);
      expect((await f.api(`/api/projects/${f.projectId}/archive`, 'POST')).status()).toBe(204);
      expect(await mine()).toBe(false);
      expect((await f.api(`/api/projects/${f.projectId}/reactivate`, 'POST')).status()).toBe(204);
      expect(await mine()).toBe(true);
    }, 'Horas-arquivadas');
  });
