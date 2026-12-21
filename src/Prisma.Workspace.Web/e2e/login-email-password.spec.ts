import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test('o login só oferece e-mail e senha, sem SSO', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
  await expect(page.getByLabel('E-mail corporativo')).toBeVisible();
  await expect(page.getByLabel('Senha', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Entrar\s*→$/ })).toBeVisible();
  await expect(page.getByText(/\bSSO\b|conta corporativa/i)).toHaveCount(0);
  await expect(page.getByText('ou', { exact: true })).toHaveCount(0);
});

test('entrar com e-mail e senha abre os projetos', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('E-mail corporativo').fill(process.env.E2E_TEST_USER_EMAIL!);
  await page.getByLabel('Senha', { exact: true }).fill(process.env.E2E_TEST_USER_PASSWORD!);
  await page.getByRole('button', { name: /^Entrar\s*→$/ }).click();
  // "/login" não é rota da área autenticada: o App leva para os projetos.
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole('button', { name: /Novo projeto/i })).toBeVisible();
});
