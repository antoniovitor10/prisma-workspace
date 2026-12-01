import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { SmtpFake } from './fixtures/smtp-fake';

// Triagem com e-mail de verdade (SMTP falso no runner), visão do solicitante externo e links da busca.
// A instância com SMTP tem banco próprio e só existe em scripts/ci-e2e.sh.
const appUrl = process.env.E2E_MAIL_APP_URL ?? '';
const smtpPort = Number(process.env.E2E_SMTP_FAKE_PORT ?? 18749);

test.skip(!appUrl, 'Exige a instância com SMTP de teste (scripts/ci-e2e.sh).');
test.use({ storageState: { cookies: [], origins: [] }, baseURL: appUrl });

const mailbox = new SmtpFake();
test.beforeAll(async () => { if (appUrl) await mailbox.start(smtpPort); });
test.afterAll(async () => { await mailbox.stop(); });

const newPassword = () => `Aa1!${randomBytes(12).toString('hex')}`;
const newEmail = () => `portal-${randomUUID()}@example.test`;

type Headers = Record<string, string>;
type Project = { id: string; key: string; defaultBoardId?: string; boards: Array<{ id: string }> };
type Queue = Array<{ id: string; protocol: string; workItemId: string; completedAt?: string; triageEvents: unknown[] }>;
type Created = { protocol: string; accessKey: string };

async function adminSession(request: APIRequestContext): Promise<Headers> {
  const login = await request.post(`${appUrl}/api/auth/login`, {
    data: { email: process.env.E2E_TEST_USER_EMAIL, password: process.env.E2E_TEST_USER_PASSWORD },
  });
  expect(login.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await login.json()).accessToken}` };
  const organizations = await (await request.get(`${appUrl}/api/organizations`, { headers })).json();
  return { ...headers, 'X-Organization-Id': organizations[0].id as string };
}

/** Portal com endereço novo a cada teste: o limite de envios é por rota. */
async function openPortal(request: APIRequestContext, headers: Headers) {
  const projects = await (await request.get(`${appUrl}/api/projects`, { headers })).json() as Project[];
  const summary = projects.find(item => item.key === 'DEMO') ?? projects[0];
  const project = await (await request.get(`${appUrl}/api/projects/${summary.id}`, { headers })).json() as Project;
  const slug = `avisos-${randomBytes(6).toString('hex')}`;
  const portal = await request.put(`${appUrl}/api/projects/${project.id}/external-portal`, { headers, data: {
    boardId: project.defaultBoardId ?? project.boards[0].id, publicSlug: slug, isEnabled: true,
    requiresAuthentication: false, accessModes: 1,
  } });
  expect(portal.ok(), await portal.text()).toBeTruthy();
  const form = await request.post(`${appUrl}/api/projects/${project.id}/external-portal/forms`, { headers, data: {
    publicSlug: slug, title: 'Avisos', isEnabled: true, isDefault: false, defaultPriority: 1, maxFiles: 1,
    maxFileSizeBytes: 1_000_000, allowedExtensions: '.pdf', allowedMimeTypes: 'application/pdf',
    minimumCompletionSeconds: 0, assignmentRules: [], fields: [
      { key: 'nome', label: 'Nome', type: 1, kind: 5, isRequired: true, position: 0, maxLength: 200 },
      { key: 'email', label: 'E-mail', type: 3, kind: 6, isRequired: true, position: 1, maxLength: 320 },
      { key: 'assunto', label: 'Assunto', type: 1, kind: 1, isRequired: true, position: 2, maxLength: 500 },
    ],
  } });
  expect(form.ok(), await form.text()).toBeTruthy();
  return slug;
}

async function submit(request: APIRequestContext, slug: string, email: string, subject: string): Promise<Created> {
  const response = await request.post(`${appUrl}/api/public/portals/${slug}/forms/${slug}/submissions`, {
    multipart: { payload: JSON.stringify({
      values: { nome: 'Solicitante Teste', email, assunto: subject },
      startedAt: new Date(Date.now() - 60_000).toISOString(),
    }) },
  });
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail corporativo').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar →', exact: true }).click();
  await expect(page.locator('main')).toBeVisible();
}

const signInAdmin = (page: Page) =>
  signIn(page, process.env.E2E_TEST_USER_EMAIL!, process.env.E2E_TEST_USER_PASSWORD!);

const portalLink = (body: string) => /\S*\/portal\/\S+/.exec(body)?.[0];

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
}

async function triageClick(page: Page, protocol: string, button: string) {
  const [response] = await Promise.all([
    page.waitForResponse(answer => answer.request().method() === 'POST'
      && answer.url().includes(`/external-requests/${protocol}/triage`)),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  expect(response.ok(), await response.text()).toBeTruthy();
}

test('pedir informações e recusar usam diálogo e chegam ao solicitante por e-mail com link completo', async ({ page, request }) => {
  const headers = await adminSession(request);
  const slug = await openPortal(request, headers);
  const email = newEmail();
  const subject = `Pedido ${randomUUID()}`;
  const { protocol, accessKey } = await submit(request, slug, email, subject);
  await expect.poll(() => mailbox.to(email).length).toBe(1);
  expect(portalLink(mailbox.to(email)[0].body)).toBe(
    `${appUrl}/portal/${slug}/acompanhar?protocol=${protocol}&key=${accessKey}`);

  await signInAdmin(page);
  await page.goto('/requests');
  await page.getByRole('button', { name: new RegExp(protocol) }).click();
  await page.getByRole('button', { name: 'Pedir informações' }).click();
  const info = page.getByRole('dialog', { name: 'Pedir informações' });
  await expect(info.getByRole('button', { name: 'Enviar pedido' })).toBeDisabled();
  await info.getByLabel('Quais informações o solicitante deve complementar?').fill('Qual o setor?');
  await info.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(info).toBeHidden();
  await expect(page.getByText('Triagem · Aguardando informações')).toBeVisible();
  await expect.poll(() => mailbox.to(email).length).toBe(2);
  expect(mailbox.to(email)[1].body).toContain('Qual o setor?');
  expect(portalLink(mailbox.to(email)[1].body)).toBe(`${appUrl}/portal/${slug}/acompanhar?protocol=${protocol}`);

  // Cancelar não recusa nem avisa.
  const refuse = page.getByRole('dialog', { name: 'Recusar solicitação' });
  await page.getByRole('button', { name: 'Recusar', exact: true }).click();
  await expect(refuse).toContainText('será enviada ao solicitante');
  await noHorizontalScroll(page);
  await refuse.getByLabel('Justificativa da recusa').fill('descartado');
  await refuse.getByRole('button', { name: 'Cancelar' }).click();
  await expect(refuse).toBeHidden();
  await expect(page.getByText('Triagem · Aguardando informações')).toBeVisible();

  await page.getByRole('button', { name: 'Recusar', exact: true }).click();
  await refuse.getByLabel('Justificativa da recusa').fill('Fora do nosso atendimento.');
  await refuse.getByRole('button', { name: 'Recusar e enviar' }).click();
  await expect(refuse).toBeHidden();
  await expect(page.getByText('Triagem · Recusada')).toBeVisible();
  await expect.poll(() => mailbox.to(email).length).toBe(3);
  const rejected = mailbox.to(email)[2].body;
  expect(rejected).toContain('Justificativa: Fora do nosso atendimento.');
  expect(rejected).not.toContain('descartado');
  expect(portalLink(rejected)).toBe(`${appUrl}/portal/${slug}/acompanhar?protocol=${protocol}`);

  await page.goto(`/portal/${slug}/acompanhar?protocol=${protocol}&key=${accessKey}`);
  await expect(page.getByRole('heading', { name: subject })).toBeVisible();
  await expect(page.getByText('Solicitação recusada. Justificativa: Fora do nosso atendimento.')).toBeVisible();
});

test('enviar ao Kanban em coluna concluída conclui; sair dela reabre e o histórico acompanha', async ({ page, request }) => {
  const headers = await adminSession(request);
  const slug = await openPortal(request, headers);
  const { protocol } = await submit(request, slug, newEmail(), `Pedido ${randomUUID()}`);
  const find = async () => (await (await request.get(`${appUrl}/api/external-requests`, { headers })).json() as Queue)
    .find(item => item.protocol === protocol)!;

  await signInAdmin(page);
  // Link de notificação: abre direto a solicitação.
  const { id, workItemId } = await find();
  await page.goto(`/requests?request=${id}`);
  await expect(page.getByText(/Triagem · Nova/)).toBeVisible();
  await page.getByLabel('Coluna do Kanban').selectOption({ label: 'Concluído' });
  await triageClick(page, protocol, 'Enviar ao Kanban');
  expect((await find()).completedAt).toBeTruthy();

  await page.getByLabel('Coluna do Kanban').selectOption({ label: 'Em andamento' });
  await triageClick(page, protocol, 'Enviar ao Kanban');
  expect((await find()).completedAt ?? null).toBeNull();

  const timeline = await (await request.get(`${appUrl}/api/WorkItems/${workItemId}/timeline`, { headers })).json() as
    { items: Array<{ toColumnName: string }> };
  expect(timeline.items.map(item => item.toColumnName)).toEqual(['Em andamento', 'Concluído']);
});

test('solicitante externo entra e vê só as próprias solicitações, sem triagem', async ({ page, request }) => {
  const headers = await adminSession(request);
  const slug = await openPortal(request, headers);
  const email = newEmail();
  const password = newPassword();
  const invitation = await request.post(`${appUrl}/api/organizations/current/invitations`, {
    headers, data: { email, role: 8, expiresInDays: 7 },
  });
  expect(invitation.status()).toBe(200);
  const completed = await request.post(`${appUrl}/api/auth/invitation/complete`, { data: {
    token: (await invitation.json()).token, password, createAccount: true, fullName: 'Solicitante Externo', confirmPassword: password,
  } });
  expect(completed.status()).toBe(200);

  const mine = await submit(request, slug, email, `Minha ${randomUUID()}`);
  const other = await submit(request, slug, newEmail(), `De outra pessoa ${randomUUID()}`);

  await signIn(page, email, password);
  await page.goto('/requests');
  await expect(page.getByRole('heading', { name: 'Minhas solicitações' })).toBeVisible();
  await expect(page.getByText(mine.protocol, { exact: true })).toBeVisible();
  await expect(page.getByText(other.protocol, { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: new RegExp(mine.protocol) }).click();
  await expect(page.getByRole('heading', { name: 'Situação · Nova' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recusar', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Abrir tarefa/ })).toHaveCount(0);
  await noHorizontalScroll(page);

  const answers = await page.evaluate(async protocol => {
    const authorized = {
      Authorization: `Bearer ${localStorage.getItem('prisma_workspace_token')}`,
      'X-Organization-Id': localStorage.getItem('prisma_workspace_organization') ?? '',
      'Content-Type': 'application/json',
    };
    const list = await (await fetch('/api/external-requests', { headers: authorized })).json();
    const triage = await fetch(`/api/external-requests/${protocol}/triage`, {
      method: 'POST', headers: authorized, body: JSON.stringify({ action: 2 }),
    });
    return { list, triage: triage.status };
  }, mine.protocol) as { list: Queue; triage: number };
  expect(answers.list.map(item => item.protocol)).toEqual([mine.protocol]);
  expect(answers.list[0].triageEvents).toEqual([]);
  expect([403, 404]).toContain(answers.triage);
});

test('busca: o resultado de pessoa abre Configurações e o de solicitação abre a fila', async ({ page, request }) => {
  const headers = await adminSession(request);
  const slug = await openPortal(request, headers);
  const subject = `Busca ${randomUUID()}`;
  const { protocol } = await submit(request, slug, newEmail(), subject);
  const queue = await (await request.get(`${appUrl}/api/external-requests`, { headers })).json() as Queue;
  const { id, workItemId } = queue.find(item => item.protocol === protocol)!;
  await signInAdmin(page);
  const palette = page.getByRole('dialog', { name: 'Pesquisa global' });

  await page.getByRole('button', { name: 'Abrir pesquisa global (Ctrl K)' }).click();
  await palette.getByLabel('Pesquisar em toda a plataforma').fill(process.env.E2E_TEST_USER_EMAIL!);
  await palette.getByRole('button', { name: new RegExp(process.env.E2E_TEST_USER_EMAIL!.split('@')[0]) }).first().click();
  await expect(page).toHaveURL(/\/settings\?member=/);
  await expect(page.getByRole('heading', { name: 'Membros', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Abrir pesquisa global (Ctrl K)' }).click();
  await palette.getByLabel('Pesquisar em toda a plataforma').fill(subject);
  // O mesmo título aparece como tarefa e como solicitação; a da solicitação traz o protocolo.
  await palette.getByRole('button', { name: new RegExp(`${subject}.*${protocol}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/requests\\?request=${id}$`));
  await expect(page.getByRole('heading', { name: subject })).toBeVisible();

  await page.getByRole('button', { name: 'Abrir pesquisa global (Ctrl K)' }).click();
  await palette.getByLabel('Pesquisar em toda a plataforma').fill(subject);
  await palette.getByRole('button', { name: new RegExp(`${subject}.*#\\d+`) }).click();
  await expect(page).toHaveURL(new RegExp(`/backlog\\?item=${workItemId}`));
  // O card só abre quando o id do link é o mesmo que a tela recebe da API.
  await expect(page.getByRole('dialog').getByText(subject).first()).toBeVisible();
});
