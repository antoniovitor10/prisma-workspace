import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { SmtpFake } from './fixtures/smtp-fake';

// Percorre a confirmação de e-mail com o e-mail de verdade, recebido por um SMTP falso no runner.
// A instância com SMTP tem banco próprio e só existe em scripts/ci-e2e.sh.
const appUrl = process.env.E2E_MAIL_APP_URL ?? '';
const smtpPort = Number(process.env.E2E_SMTP_FAKE_PORT ?? 18749);

test.skip(!appUrl, 'Exige a instância com SMTP de teste (scripts/ci-e2e.sh).');
test.use({ storageState: { cookies: [], origins: [] }, baseURL: appUrl });

const mailbox = new SmtpFake();
test.beforeAll(async () => { if (appUrl) await mailbox.start(smtpPort); });
test.afterAll(async () => { await mailbox.stop(); });

const accepted = /Se houver uma conta aguardando confirmação com este e-mail/;
const newPassword = () => `Aa1!${randomBytes(12).toString('hex')}`;
const newEmail = () => `confirma-${randomUUID()}@example.test`;
const resendButton = (page: Page) => page.getByRole('button', { name: 'Reenviar e-mail de confirmação' });

async function register(request: APIRequestContext, email: string, password: string) {
  const response = await request.post(`${appUrl}/api/auth/register`, { data: { fullName: 'Pessoa Pendente', email, password } });
  expect(response.status()).toBe(202);
  expect((await response.json()).confirmationEmailSent).toBe(true);
  return linkOf(email, 1);
}

/** Link do último e-mail, depois que a caixa tiver exatamente `count` mensagens. */
async function linkOf(email: string, count: number) {
  await expect.poll(() => mailbox.to(email).length).toBe(count);
  const link = /https?:\/\/\S+/.exec(mailbox.to(email).at(-1)!.body)?.[0];
  expect(link, 'O e-mail precisa trazer o link.').toBeTruthy();
  return link!;
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('E-mail corporativo').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar →', exact: true }).click();
}

async function confirmAndSignIn(page: Page, link: string, email: string, password: string) {
  expect(link).toContain('mode=confirm-email');
  await page.goto(link);
  await expect(page.getByRole('status')).toContainText('E-mail confirmado. Você já pode entrar.');
  await signIn(page, email, password);
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('prisma_workspace_token'))).toBeTruthy();
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('login recusado oferece o reenvio, respeita a espera e o novo link confirma', async ({ page, request }) => {
  const email = newEmail();
  const password = newPassword();
  await register(request, email, password);

  await page.clock.install();
  await page.goto('/login');
  await signIn(page, email, password);
  await expect(page.getByRole('alert')).toContainText('Confirme seu e-mail antes de entrar.');
  await resendButton(page).click();
  await expect(page.getByRole('status')).toContainText(accepted);
  await expect(resendButton(page)).toBeDisabled();
  await expect(page.getByText(/Você pode reenviar de novo em \d+ s\./)).toBeVisible();
  expect(await noHorizontalScroll(page)).toBeTruthy();
  await linkOf(email, 2);

  await page.clock.runFor(31_000);
  await expect(resendButton(page)).toBeEnabled();
  await resendButton(page).click();
  await confirmAndSignIn(page, await linkOf(email, 3), email, password);
});

test('cadastro concluído oferece o reenvio para o mesmo e-mail', async ({ page }) => {
  const email = newEmail();
  await page.goto('/login');
  await page.getByRole('button', { name: 'registre-se', exact: true }).click();
  await page.getByLabel('Nome completo', { exact: true }).fill('Pessoa Pendente');
  await page.getByLabel('E-mail corporativo').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(newPassword());
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Cadastro criado. Confirme o e-mail enviado antes de entrar.');
  await linkOf(email, 1);
  await resendButton(page).click();
  await expect(page.getByRole('status')).toContainText(accepted);
  expect(await linkOf(email, 2)).toContain('mode=confirm-email');
});

test('cadastro com o e-mail fora do ar não diz que enviou; o reenvio resolve depois', async ({ page }) => {
  const email = newEmail();
  const password = newPassword();
  await mailbox.stop();
  try {
    await page.goto('/login');
    await page.getByRole('button', { name: 'registre-se', exact: true }).click();
    await page.getByLabel('Nome completo', { exact: true }).fill('Pessoa Pendente');
    await page.getByLabel('E-mail corporativo').fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Cadastro criado, mas não conseguimos enviar o e-mail de confirmação.');
    await expect(page.getByText(/Confirme o e-mail enviado/)).toHaveCount(0);
  } finally { await mailbox.start(smtpPort); }
  await resendButton(page).click();
  await expect(page.getByRole('status')).toContainText(accepted);
  await confirmAndSignIn(page, await linkOf(email, 1), email, password);
});

test('redefinir a senha não confirma: o link antigo deixa de valer e um novo já chega', async ({ page, request }) => {
  const email = newEmail();
  const password = newPassword();
  const oldLink = await register(request, email, newPassword());
  expect((await request.post(`${appUrl}/api/auth/forgot-password`, { data: { email } })).status()).toBe(202);

  await page.goto(await linkOf(email, 2));
  await page.getByLabel('Nova senha', { exact: true }).fill(password);
  await page.getByLabel('Confirmar nova senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Redefinir senha' }).click();
  await expect(page.getByRole('status')).toContainText('Falta confirmar seu e-mail: abra o novo link que enviamos');
  await expect(resendButton(page)).toBeVisible();
  await signIn(page, email, password);
  await expect(page.getByRole('alert')).toContainText('Confirme seu e-mail antes de entrar.');
  const newLink = await linkOf(email, 3);

  await page.goto(oldLink);
  await expect(page.getByRole('alert')).toContainText('Este link de confirmação é inválido ou já expirou.');
  await confirmAndSignIn(page, newLink, email, password);
});

test('link de confirmação inválido pede só o e-mail e reenvia', async ({ page, request }) => {
  const email = newEmail();
  const password = newPassword();
  const link = new URL(await register(request, email, password));
  link.searchParams.set('token', 'codigo-invalido');

  await page.goto(link.href);
  await expect(page.getByRole('alert')).toContainText('Este link de confirmação é inválido ou já expirou.');
  await expect(page.getByRole('heading', { name: 'Confirmar e-mail' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Entrar/ })).toHaveCount(0);
  await expect(page.getByLabel('Senha', { exact: true })).toHaveCount(0);
  expect(await noHorizontalScroll(page)).toBeTruthy();
  await page.getByLabel('E-mail da conta').fill(email);
  await resendButton(page).click();
  await expect(page.getByRole('status')).toContainText(accepted);
  await expect(resendButton(page)).toBeDisabled();
  await confirmAndSignIn(page, await linkOf(email, 2), email, password);

  await page.goto('/auth?mode=confirm-email&userId=qualquer');
  await expect(page.getByRole('alert')).toContainText('Este link de confirmação está incompleto.');
  await page.getByRole('button', { name: 'Voltar para o login' }).click();
});

test('conta inexistente, confirmada e pendente recebem a mesma resposta; só a pendente recebe e-mail', async ({ request }) => {
  const pending = newEmail();
  await register(request, pending, newPassword());
  const unknown = newEmail();
  const confirmed = process.env.E2E_TEST_USER_EMAIL!;
  const before = mailbox.to(confirmed).length;
  const answers = [];
  // A pendente vai por último: a fila é em ordem, então o e-mail dela prova que as outras já foram tratadas.
  for (const email of [unknown, confirmed, pending])
    answers.push(await request.post(`${appUrl}/api/auth/resend-confirmation`, { data: { email } }));
  expect(answers.map(answer => answer.status())).toEqual([202, 202, 202]);
  const bodies = await Promise.all(answers.map(answer => answer.text()));
  expect(new Set(bodies).size).toBe(1);
  await linkOf(pending, 2);
  expect(mailbox.to(unknown)).toHaveLength(0);
  expect(mailbox.to(confirmed)).toHaveLength(before);
});

test('e-mail malformado é recusado em português', async ({ request }) => {
  const response = await request.post(`${appUrl}/api/auth/resend-confirmation`, { data: { email: 'sem-arroba' } });
  expect(response.status()).toBe(400);
  expect(JSON.stringify(await response.json())).toContain('Informe um e-mail válido.');
});
