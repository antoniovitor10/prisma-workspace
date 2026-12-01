import { test, expect } from './fixtures/test';

test('erro ao editar permanece visivel no topo e status usa o nome da coluna', async ({ page, authenticatedGoto, resolveSeedProject }) => {
  const project = await resolveSeedProject();
  await authenticatedGoto(`/projects/${project.id}/backlog`);
  // A edição parte do detalhe já carregado; antes disso não há valor anterior para restaurar.
  const loaded = page.waitForResponse(r => r.request().method() === 'GET' && /^\/api\/workitems\/[0-9a-f-]{36}$/i.test(new URL(r.url()).pathname));
  await page.getByRole('button', { name: /^Abrir detalhes de / }).first().click();
  await (await loaded).finished();
  const dialog = page.locator('[role="dialog"][aria-describedby^="task-description-"]');
  const status = dialog.getByRole('combobox', { name: 'Status', exact: true });
  await expect(status.locator('option:checked')).not.toHaveText('Sem coluna');
  await expect(dialog.getByLabel('Coluna atual', { exact: true })).toHaveText(await status.locator('option:checked').innerText());
  await page.route('**/api/WorkItems/*', async route => {
    if (route.request().method() === 'PUT') {
      await route.fulfill({ status: 403, contentType: 'application/problem+json', body: JSON.stringify({ title: 'Acesso negado', detail: 'Você não tem permissão para editar esta tarefa.', status: 403 }) });
    } else await route.continue();
  });
  const heading = dialog.getByTitle('Clique duas vezes para editar o título');
  const original = (await heading.innerText()).trim();
  await dialog.getByRole('button', { name: 'Editar título', exact: true }).click();
  const title = dialog.getByRole('textbox', { name: 'Editar título', exact: true });
  await title.fill(`${original} tentativa recusada`);
  await title.press('Tab');
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('permissão');
  await expect(heading).toHaveText(original);
  const bounds = await alert.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThan(page.viewportSize()!.height);
});

test('checkbox obrigatorio de campo personalizado mantem tamanho compacto', async ({ page, authenticatedGoto, resolveSeedProject }) => {
  const project = await resolveSeedProject();
  await authenticatedGoto(`/projects/${project.id}/settings?secao=classificacao`);
  // A categoria e acionada pela interface para nao depender da chave de URL.
  const category = page.getByRole('button', { name: /Classificação/ });
  if (await category.count()) await category.click();
  const checkbox = page.getByRole('checkbox', { name: 'Obrigatório', exact: true });
  await expect(checkbox).toBeVisible();
  const box = await checkbox.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(20);
  expect(box!.height).toBeLessThanOrEqual(20);
});

test('erro de permissao ao criar equipe aparece junto do formulario', async ({ page, authenticatedGoto }) => {
  await page.route('**/api/teams', async route => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status:403, contentType:'application/problem+json', body:JSON.stringify({ title:'Acesso negado', detail:'Você não tem permissão para criar equipes.', status:403 }) });
    } else await route.continue();
  });
  await authenticatedGoto('/teams');
  const input = page.getByPlaceholder('Nome da nova equipe');
  await input.fill('Equipe sem permissão');
  await page.getByRole('button', { name:'Criar equipe' }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('permissão');
  const formBox = await input.locator('xpath=..').boundingBox();
  const alertBox = await alert.boundingBox();
  expect(formBox).not.toBeNull();
  expect(alertBox).not.toBeNull();
  expect(alertBox!.y - (formBox!.y + formBox!.height)).toBeLessThanOrEqual(16);
});
