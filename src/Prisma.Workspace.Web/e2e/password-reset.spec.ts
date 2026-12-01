import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { SmtpFake } from './fixtures/smtp-fake';

// Percorre a recuperação de senha com o e-mail de verdade, recebido por um SMTP falso no runner.
// A instância com SMTP tem banco próprio e só existe em scripts/ci-e2e.sh.
const appUrl = process.env.E2E_MAIL_APP_URL ?? '';
const smtpPort = Number(process.env.E2E_SMTP_FAKE_PORT ?? 18749);

test.skip(!appUrl, 'Exige a instância com SMTP de teste (scripts/ci-e2e.sh).');
// Uma sessão limpa por teste, na origem da instância com e-mail.
test.use({ storageState: { cookies: [], origins: [] }, baseURL: appUrl });

const mailbox = new SmtpFake();
test.beforeAll(async () => { if (appUrl) await mailbox.start(smtpPort); });
test.afterAll(async () => { await mailbox.stop(); });

// Senhas nascem a cada execução: nada fixo no repositório nem impresso no relatório.
const newPassword = () => `Aa1!${randomBytes(12).toString('hex')}`;
const newEmail = () => `senha-${randomUUID()}@example.test`;

async function adminSession(request: APIRequestContext) {
  const login = await request.post(`${appUrl}/api/auth/login`, {
    data: { email: process.env.E2E_TEST_USER_EMAIL, password: process.env.E2E_TEST_USER_PASSWORD },
  });
  expect(login.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await login.json()).accessToken}` };
  const organizations = await (await request.get(`${appUrl}/api/organizations`, { headers })).json();
  return { ...headers, 'X-Organization-Id': organizations[0].id as string };
}

/** Pessoa confirmada e membro da organização, criada pelo convite real. */
async function createMember(request: APIRequestContext, email: string, password: string) {
  const invitation = await request.post(`${appUrl}/api/organizations/current/invitations`, {
    headers: await adminSession(request), data: { email, role: 7, expiresInDays: 7 },
  });
  expect(invitation.status()).toBe(200);
  const completed = await request.post(`${appUrl}/api/auth/invitation/complete`, {
    data: { token: (await invitation.json()).token, password, createAccount: true, fullName: 'Pessoa Teste', confirmPassword: password },
  });
  expect(completed.status()).toBe(200);
}

async function requestLink(page: Page, email: string) {
  const before = mailbox.to(email).length;
  await page.goto('/login');
  await page.getByRole('button', { name: 'Esqueceu sua senha?' }).click();
  await page.getByLabel('E-mail para recuperação').fill(email);
  await page.getByRole('button', { name: 'Enviar instruções' }).click();
  await expect(page.getByText('Se o e-mail estiver cadastrado, você receberá as instruções de recuperação.')).toBeVisible();
  await expect.poll(() => mailbox.to(email).length).toBe(before + 1);
  const link = /https?:\/\/\S+/.exec(mailbox.to(email).at(-1)!.body)?.[0];
  expect(link, 'O e-mail precisa trazer o link.').toBeTruthy();
  return link!;
}

async function setPassword(page: Page, password: string) {
  await page.getByLabel('Nova senha', { exact: true }).fill(password);
  await page.getByLabel('Confirmar nova senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Redefinir senha' }).click();
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('E-mail corporativo').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar →', exact: true }).click();
}

test('pede, recebe o link, redefine e entra; o link e a senha antiga deixam de valer', async ({ page, request }) => {
  const email = newEmail();
  const oldPassword = newPassword();
  const password = newPassword();
  await createMember(request, email, oldPassword);

  const link = await requestLink(page, email);
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Nova senha' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /e-mail/i })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await setPassword(page, password);
  await expect(page.getByRole('status')).toContainText('Senha redefinida.');
  expect(new URL(page.url()).search).toBe('');

  await signIn(page, email, oldPassword);
  await expect(page.getByRole('alert')).toContainText('E-mail ou senha inválidos.');
  await signIn(page, email, password);
  await expect(page.locator('main')).toBeVisible();

  // Mesmo link, outra vez: recusado com orientação, e a senha nova continua valendo.
  await page.goto(link);
  await setPassword(page, newPassword());
  await expect(page.getByRole('alert')).toContainText('Este link é inválido ou já expirou');
  await page.getByRole('button', { name: 'Pedir um novo link' }).click();
  await expect(page.getByLabel('E-mail para recuperação')).toBeVisible();
  expect((await request.post(`${appUrl}/api/auth/login`, { data: { email, password } })).status()).toBe(200);
});

test('o link funciona com a sessão de outra pessoa aberta no mesmo navegador', async ({ page, request, context }) => {
  const email = newEmail();
  const password = newPassword();
  const otherEmail = newEmail();
  const otherPassword = newPassword();
  await createMember(request, email, newPassword());
  await createMember(request, otherEmail, otherPassword);
  const link = await requestLink(page, email);

  await page.goto('/login');
  await signIn(page, otherEmail, otherPassword);
  await expect(page.locator('main')).toBeVisible();

  const tab = await context.newPage();
  await tab.goto(link);
  await expect(tab.getByRole('heading', { name: 'Nova senha' })).toBeVisible();
  await expect(tab.getByText(/outra conta aberta neste navegador/i)).toBeVisible();
  await setPassword(tab, password);
  await expect(tab.getByRole('status')).toContainText('Senha redefinida.');
  await signIn(tab, email, password);
  await expect(tab.locator('main')).toBeVisible();
  const signedIn = await tab.evaluate(() => JSON.parse(atob(
    localStorage.getItem('prisma_workspace_token')!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
  ) as Record<string, string>);
  expect(Object.values(signedIn)).toContain(email);
});

test('sessão aberta em outra aba depois de abrir o link não impede a redefinição', async ({ page, request, context }) => {
  const email = newEmail();
  const password = newPassword();
  await createMember(request, email, newPassword());
  await page.goto(await requestLink(page, email));
  await expect(page.getByRole('heading', { name: 'Nova senha' })).toBeVisible();

  // Outra aba entra com a conta do administrador; a organização guardada no navegador é de outra conta.
  const tab = await context.newPage();
  await tab.goto('/login');
  await signIn(tab, process.env.E2E_TEST_USER_EMAIL!, process.env.E2E_TEST_USER_PASSWORD!);
  await expect(tab.locator('main')).toBeVisible();
  await page.evaluate(id => localStorage.setItem('prisma_workspace_organization', id), randomUUID());

  await setPassword(page, password);
  await expect(page.getByRole('status')).toContainText('Senha redefinida.');
  await signIn(page, email, password);
  await expect(page.locator('main')).toBeVisible();
});

test('redefinir encerra a sessão que a própria pessoa tinha em outro dispositivo', async ({ page, request, browser }) => {
  const email = newEmail();
  const oldPassword = newPassword();
  await createMember(request, email, oldPassword);
  const device = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: appUrl });
  try {
    const devicePage = await device.newPage();
    await devicePage.goto('/login');
    await signIn(devicePage, email, oldPassword);
    await expect(devicePage.locator('main')).toBeVisible();

    await page.goto(await requestLink(page, email));
    await setPassword(page, newPassword());
    await expect(page.getByRole('status')).toContainText('Senha redefinida.');
    const refreshed = await devicePage.evaluate(async () =>
      (await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })).status);
    expect(refreshed).toBe(401);
  } finally { await device.close(); }
});

test('conta bloqueada por tentativas erradas volta a entrar depois de redefinir', async ({ page, request }) => {
  const email = newEmail();
  const password = newPassword();
  await createMember(request, email, newPassword());
  for (let attempt = 0; attempt < 5; attempt += 1)
    await request.post(`${appUrl}/api/auth/login`, { data: { email, password: newPassword() } });
  expect((await request.post(`${appUrl}/api/auth/login`, { data: { email, password: newPassword() } })).status()).toBe(423);

  await page.goto(await requestLink(page, email));
  await setPassword(page, password);
  await expect(page.getByRole('status')).toContainText('Senha redefinida.');
  await signIn(page, email, password);
  await expect(page.locator('main')).toBeVisible();
});

test('conta sem e-mail confirmado redefine, mas o login orienta a confirmar', async ({ page, request }) => {
  const email = newEmail();
  const password = newPassword();
  expect((await request.post(`${appUrl}/api/auth/register`, {
    data: { fullName: 'Pessoa Pendente', email, password: newPassword() },
  })).status()).toBe(202);
  await expect.poll(() => mailbox.to(email).length).toBe(1);

  await page.goto(await requestLink(page, email));
  await setPassword(page, password);
  await expect(page.getByRole('status')).toContainText('Senha redefinida.');
  await signIn(page, email, password);
  await expect(page.getByRole('alert')).toContainText('Confirme seu e-mail antes de entrar.');
});

test('e-mail sem cadastro recebe a mesma resposta e nenhum e-mail', async ({ page, request }) => {
  const known = newEmail();
  await createMember(request, known, newPassword());
  const unknown = newEmail();
  const answers = await Promise.all([known, unknown].map(email =>
    request.post(`${appUrl}/api/auth/forgot-password`, { data: { email } })));
  expect(answers.map(answer => answer.status())).toEqual([202, 202]);
  expect(await answers[0].json()).toEqual(await answers[1].json());
  await page.goto('/login');
  await page.getByRole('button', { name: 'Esqueceu sua senha?' }).click();
  await page.getByLabel('E-mail para recuperação').fill(unknown);
  await page.getByRole('button', { name: 'Enviar instruções' }).click();
  await expect(page.getByRole('status')).toContainText('Se o e-mail estiver cadastrado');
  expect(mailbox.to(unknown)).toHaveLength(0);
});

test('link incompleto não deixa tentar e leva a pedir outro', async ({ page }) => {
  await page.goto('/auth?mode=reset-password&userId=qualquer');
  await expect(page.getByRole('alert')).toContainText('Este link está incompleto');
  await expect(page.getByRole('button', { name: 'Redefinir senha' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Pedir um novo link' }).click();
  await expect(page.getByRole('heading', { name: 'Recuperar senha' })).toBeVisible();
});
