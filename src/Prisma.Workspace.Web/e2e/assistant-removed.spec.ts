import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/test';

/** ADR-0110: o assistente de IA saiu da tela e da API. */
const apiUrl = process.env.E2E_API_URL ?? 'http://127.0.0.1:5400';

/** A tela consultava a IA ao abrir: sem consulta, o botão não pode aparecer mais tarde. */
function watchAssistantRequests(page: Page) {
  const calls: string[] = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (/^\/api\/(admin\/|organizations\/current\/)?ai(\/|$)/.test(pathname)) calls.push(pathname);
  });
  return calls;
}

async function expectNoAssistant(page: Page) {
  await expect(page.getByRole('button', { name: /assistente/i })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: /assistente/i })).toHaveCount(0);
}

test('Início e Kanban não têm botão nem painel do assistente', async ({ page, authenticatedGoto, resolveSeedProject }) => {
  const calls = watchAssistantRequests(page);
  await authenticatedGoto('/home');
  await expect(page.getByRole('heading', { name: 'O trabalho que importa, claro desde o primeiro olhar.' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expectNoAssistant(page);

  const project = await resolveSeedProject();
  await authenticatedGoto(`/boards/${project.boards[0].id}`);
  await expect(page.locator('[data-stage-id]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expectNoAssistant(page);
  expect(calls).toEqual([]);
});

test('Configurações da organização não têm seção de IA', async ({ page, authenticatedGoto }) => {
  const calls = watchAssistantRequests(page);
  await authenticatedGoto('/settings');
  await expect(page.getByRole('heading', { name: 'Preferências gerais' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Perfil do convite', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: /\bIA\b|assistente/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Adicionar conexão' })).toHaveCount(0);
  await expectNoAssistant(page);
  expect(calls).toEqual([]);
});

test('a API do assistente responde 404 para quem está autenticado', async ({ page, request, authenticatedGoto }) => {
  await authenticatedGoto('/home');
  const session = await page.evaluate(() => ({
    token: localStorage.getItem('prisma_workspace_token'),
    organization: localStorage.getItem('prisma_workspace_organization'),
  }));
  const headers = { Authorization: `Bearer ${session.token}`, 'X-Organization-Id': session.organization ?? '' };
  // Controle: a mesma sessão é aceita numa rota que existe.
  expect((await request.get(`${apiUrl}/api/projects`, { headers })).status()).toBe(200);
  for (const path of ['/api/ai/options', '/api/ai/status', '/api/admin/ai/connections', '/api/organizations/current/ai/usage']) {
    const response = await request.get(`${apiUrl}${path}`, { headers });
    expect(response.status(), path).toBe(404);
    expect(response.headers()['content-type'], path).toContain('application/problem+json');
  }
});
