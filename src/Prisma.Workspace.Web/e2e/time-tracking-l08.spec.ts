import type { Page } from '@playwright/test';
import { test, expect, navigateWithApi } from './fixtures/functional';
import { withTimeFactory, withRestrictedTime, type TimeFactory, type TimeEntry, type TimeTotal, type DayTime,
  type WeeklyTime, type Justification } from './fixtures/time';

test.use({ timezoneId: 'America/Sao_Paulo' });
const drawer = (page: Page) => page.locator('[role="dialog"][aria-describedby^="task-description-"]');
const timerStatus = (page: Page) => drawer(page).getByRole('heading', { name: 'Apontamento de horas', exact: true }).locator('..').getByRole('status');
const responseTo = (page: Page, method: string, path: string) => page.waitForResponse(response =>
  response.request().method() === method && new URL(response.url()).pathname.toLowerCase() === path.toLowerCase(), { timeout: 8_000 })
  .catch(error => { throw new Error(`Resposta ${method} ${path} não chegou.`, { cause: error }); });
async function openTask(page: Page, f: TimeFactory, id: string) {
  await navigateWithApi(page, [`/api/WorkItems/${id}`],
    () => page.goto(`/projects/${f.boards.projectId}/backlog?item=${id}`, { waitUntil: 'domcontentloaded' }));
  await expect(drawer(page)).toHaveAttribute('aria-describedby', `task-description-${id}`);
  await expect(drawer(page).getByRole('button', { name: /(?:Iniciar|Parar) cronômetro/, exact: true })).toBeEnabled();
}
async function toggle(page: Page, action: 'start' | 'stop') {
  const response = responseTo(page, 'POST', `/api/TimeEntries/${action}`);
  await drawer(page).getByRole('button', { name: action === 'start' ? 'Iniciar cronômetro' : 'Parar cronômetro', exact: true }).click();
  const value = await response; expect(value.status()).toBe(200);
  const entry: TimeEntry = await value.json();
  await expect(timerStatus(page)).toContainText(action === 'start'
    ? 'Cronômetro desta tarefa em andamento' : 'Nenhum cronômetro ativo nesta sessão.');
  return entry;
}
const entries = (f: TimeFactory, id: string) => f.get<TimeEntry[]>(`/api/TimeEntries/work-item/${id}`);
const total = (f: TimeFactory, id: string) => f.get<TimeTotal>(`/api/TimeEntries/work-item/${id}/total`);
function exactInterval(entry: TimeEntry) {
  expect(entry.endedAt).not.toBeNull();
  expect(entry.durationSeconds).toBe(Math.floor((Date.parse(entry.endedAt!) - Date.parse(entry.startedAt)) / 1000));
}
async function openDay(page: Page, f: TimeFactory, date: string) {
  await navigateWithApi(page, [`/api/WorkItems/board/${f.board.id}`],
    () => page.goto(`/boards/${f.board.id}`, { waitUntil: 'domcontentloaded' }));
  await expect(page.getByLabel('Selecionar quadro')).toHaveValue(f.board.id);
  // Quem abre é membro: a coluna aparece, sem os botões de gestão.
  await expect(page.locator(`[data-stage-id="${f.stage.id}"]`).getByRole('heading', { name: f.stage.name })).toBeVisible();
  const weekly = responseTo(page, 'GET', '/api/TimeEntries/my/weekly');
  await page.getByRole('button', { name: 'Meu Tempo', exact: true }).click();
  const response = await weekly; expect(response.status()).toBe(200);
  const week: WeeklyTime = await response.json();
  const index = week.days.findIndex(day => day.date === date); expect(index).toBeGreaterThanOrEqual(0);
  const daily = responseTo(page, 'GET', '/api/me/time/daily-by-task');
  const justifications = responseTo(page, 'GET', '/api/me/time/justifications');
  await page.getByRole('heading', { name: 'Meu Tempo', exact: true }).locator('..').getByRole('button', { name: 'Ajustar', exact: true }).nth(index).click();
  expect((await daily).status()).toBe(200); expect((await justifications).status()).toBe(200);
  return page.getByRole('heading', { name: /^Ajustar: / }).locator('..');
}
const today = (page: Page) => page.evaluate(() => {
  const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
});

test('L08 cronômetro start/stop pela UI grava um intervalo positivo e total exato', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); await openTask(page, f, task.id);
    const started = await toggle(page, 'start');
    expect(started).toMatchObject({ workItemId: task.id, userId: f.person.id, endedAt: null });
    await expect.poll(async () => (await total(f, task.id)).totalSeconds).toBeGreaterThan(0);
    const stopped = await toggle(page, 'stop');
    expect(stopped.id).toBe(started.id); exactInterval(stopped); expect(stopped.durationSeconds).toBeGreaterThan(0);
    expect(await entries(f, task.id)).toEqual([expect.objectContaining({ id: stopped.id, workItemId: task.id,
      userId: f.person.id, startedAt: stopped.startedAt, endedAt: stopped.endedAt, durationSeconds: stopped.durationSeconds,
      note: null, displayName: f.person.name })]);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: stopped.durationSeconds });
    expect((await f.api('/api/TimeEntries/running')).status()).toBe(204);
  });
});

test('L08 trocar tarefa na UI encerra o anterior e mantém somente um cronômetro ativo', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const first = await f.task(); const second = await f.task(); const old = await f.start(first.id);
    await openTask(page, f, second.id);
    await expect(timerStatus(page)).toHaveText('Há um cronômetro em outra tarefa. Ao iniciar aqui, ele será encerrado automaticamente.');
    const current = await toggle(page, 'start'); expect(current.id).not.toBe(old.id);
    expect(await f.get<TimeEntry>('/api/TimeEntries/running')).toMatchObject({ id: current.id, workItemId: second.id });
    const previous = await entries(f, first.id); const next = await entries(f, second.id);
    expect(previous).toHaveLength(1); expect(previous[0].id).toBe(old.id); exactInterval(previous[0]);
    expect(Date.parse(previous[0].endedAt!)).toBeLessThanOrEqual(Date.parse(current.startedAt));
    expect([...previous, ...next].filter(entry => entry.endedAt === null).map(entry => entry.id)).toEqual([current.id]);
    const stopped = await toggle(page, 'stop'); exactInterval(stopped);
    expect(await total(f, first.id)).toMatchObject({ totalSeconds: previous[0].durationSeconds });
    expect(await total(f, second.id)).toMatchObject({ totalSeconds: stopped.durationSeconds });
  });
});

test('L08 reload restaura cronômetro ativo; reiniciar a mesma tarefa é idempotente', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); const started = await f.start(task.id); await openTask(page, f, task.id);
    // A Topbar hidrata a query compartilhada active-timer por este endpoint na recarga.
    const [response] = await navigateWithApi(page, ['/api/me/active-timer'],
      () => page.reload({ waitUntil: 'domcontentloaded' }));
    expect(await response.json()).toMatchObject({ id: started.id, startedAt: started.startedAt, workItemId: task.id });
    await expect(timerStatus(page)).toContainText('Cronômetro desta tarefa em andamento');
    expect(await f.start(task.id)).toMatchObject({ id: started.id, startedAt: started.startedAt });
    expect(await entries(f, task.id)).toEqual([expect.objectContaining({ id: started.id, endedAt: null })]);
    const stopped = await toggle(page, 'stop'); exactInterval(stopped);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: stopped.durationSeconds });
  });
});

test('L08 manual na UI recusa fim igual, persiste observação e totaliza segundos sem blocos', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); const note = f.boards.name('observação'); await openTask(page, f, task.id);
    await drawer(page).getByLabel('Início do apontamento', { exact: true }).fill('2026-10-12T14:00');
    await drawer(page).getByLabel('Fim do apontamento', { exact: true }).fill('2026-10-12T14:00');
    const refused = responseTo(page, 'POST', '/api/TimeEntries/manual');
    await drawer(page).getByRole('button', { name: 'Registrar manualmente', exact: true }).click();
    const invalid = await refused; expect(invalid.status()).toBe(400);
    expect(await invalid.json()).toMatchObject({ type: 'validation_error', title: 'Erro de validação', status: 400 });
    await expect(drawer(page).getByRole('alert')).toHaveText('O fim deve ser maior que o início.');
    expect(await entries(f, task.id)).toEqual([]);
    await drawer(page).getByLabel('Fim do apontamento', { exact: true }).fill('2026-10-12T14:02');
    await drawer(page).getByPlaceholder('Observação do apontamento (opcional)').fill(note);
    const created = responseTo(page, 'POST', '/api/TimeEntries/manual');
    await drawer(page).getByRole('button', { name: 'Registrar manualmente', exact: true }).click();
    const response = await created; expect(response.status()).toBe(201);
    const entry: TimeEntry = await response.json();
    expect(entry).toMatchObject({ workItemId: task.id, userId: f.person.id, note, durationSeconds: 120 });
    expect(Date.parse(entry.startedAt)).toBe(Date.parse('2026-10-12T14:00:00-03:00')); exactInterval(entry);
    await expect(drawer(page).getByRole('alert')).toHaveCount(0);
    const precise = await f.manual(task.id, '2026-10-12T14:03:00-03:00', '2026-10-12T14:04:01-03:00');
    expect(precise.durationSeconds).toBe(61); exactInterval(precise);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 181 });
    await openTask(page, f, task.id);
    const summary = drawer(page).getByRole('region', { name: 'Tempo geral por responsável' });
    await expect(summary.locator('article')).toHaveCount(1); await expect(summary).toContainText('0h 03min');
    const log = drawer(page).locator('details').filter({ has: page.getByText('Log de apontamentos (2)', { exact: true }) });
    await expect(log).not.toHaveAttribute('open', '');
    await log.locator('summary').click(); await expect(log).toContainText(note);
    expect((await entries(f, task.id)).map(value => value.id).sort()).toEqual([entry.id, precise.id].sort());
  });
});

test('L08 diário mostra horas próprias e justificativa da UI persiste em consulta nova', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const date = await today(page); f.trackDay(date); const task = await f.task();
    await f.manual(task.id, `${date}T09:00:00-03:00`, `${date}T09:03:00-03:00`);
    const modal = await openDay(page, f, date);
    await expect(modal).toContainText(task.title); await expect(modal).toContainText('0h03');
    await modal.getByRole('button', { name: 'Justificar o dia', exact: true }).click();
    await modal.getByRole('combobox').selectOption('Outro'); await modal.getByPlaceholder('Horas', { exact: true }).fill('2');
    const created = responseTo(page, 'POST', '/api/me/time/justifications');
    await modal.getByRole('button', { name: 'Justificar', exact: true }).click();
    const response = await created; expect(response.status()).toBe(200);
    const value: Justification = await response.json(); expect(value).toMatchObject({ reason: 'Outro', hours: 2 });
    await expect(modal.getByRole('button', { name: 'Remover justificativa Outro', exact: true })).toBeVisible();
    expect(await f.get<Justification[]>(`/api/me/time/justifications?date=${date}`)).toEqual([value]);
    expect(await f.get<DayTime[]>(`/api/me/time/daily-by-task?date=${date}`)).toEqual([{
      workItemId: task.id, title: task.title, seconds: 180,
      entries: [expect.objectContaining({ workItemId: task.id, userId: f.person.id, durationSeconds: 180 })],
    }]);
  });
});

test('L08 diminuir e excluir horas pela UI em Meu Tempo persiste no total da tarefa', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const date = await today(page); const task = await f.task();
    const entry = await f.manual(task.id, `${date}T09:00:00-03:00`, `${date}T09:03:00-03:00`);
    const modal = await openDay(page, f, date);
    await modal.getByRole('button', { name: /^Alterar apontamento/ }).click();
    const start = await modal.getByLabel('Novo início', { exact: true }).inputValue();
    await modal.getByLabel('Novo fim', { exact: true }).fill(`${start.slice(0, 14)}01`);
    const saved = responseTo(page, 'PUT', `/api/TimeEntries/${entry.id}`);
    await modal.getByRole('button', { name: 'Salvar apontamento', exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(modal).toContainText('0h01');
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 60 });

    await modal.getByRole('button', { name: /^Excluir apontamento/ }).click();
    const removed = responseTo(page, 'DELETE', `/api/TimeEntries/${entry.id}`);
    await modal.getByRole('button', { name: 'Confirmar exclusão', exact: true }).click();
    expect((await removed).status()).toBe(204);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 0 });
  });
});

test('L08 remover justificativa pela UI persiste sem alterar horas da tarefa', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const date = await today(page); f.trackDay(date); const task = await f.task();
    await f.manual(task.id, `${date}T10:00:00-03:00`, `${date}T10:02:00-03:00`);
    const created = await f.api('/api/me/time/justifications', 'POST', { date, reason: 'Outro', hours: 2 });
    expect(created.status()).toBe(200); const value: Justification = await created.json();
    const modal = await openDay(page, f, date); await modal.getByRole('button', { name: 'Justificar o dia', exact: true }).click();
    const removed = responseTo(page, 'DELETE', `/api/me/time/justifications/${value.id}`);
    await modal.getByRole('button', { name: 'Remover justificativa Outro', exact: true }).click(); expect((await removed).status()).toBe(204);
    await expect(modal.getByRole('button', { name: 'Remover justificativa Outro', exact: true })).toHaveCount(0);
    expect(await f.get<Justification[]>(`/api/me/time/justifications?date=${date}`)).toEqual([]);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 120 });
  });
});

test('L08 negação: sem vínculo não inicia timer, lança horas nem consulta apontamentos', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const date = await today(page);
    await withRestrictedTime(f, date, async ({ factory, task }) => {
      for (const endpoint of ['start', 'manual']) {
        const denied = await f.api(`/api/TimeEntries/${endpoint}`, 'POST', {
          workItemId: task.id, startedAt: `${date}T13:00:00-03:00`, endedAt: `${date}T13:01:00-03:00`,
        });
        expect(denied.status(), endpoint).toBe(404);
      }
      expect((await f.api(`/api/TimeEntries/work-item/${task.id}`)).status()).toBe(404);
      expect((await f.api(`/api/TimeEntries/work-item/${task.id}/total`)).status()).toBe(404);
      expect((await f.api('/api/TimeEntries/running')).status()).toBe(204);
      expect(await factory.get<TimeEntry[]>(`/api/TimeEntries/work-item/${task.id}`)).toHaveLength(1);
      expect(await factory.get<TimeTotal>(`/api/TimeEntries/work-item/${task.id}/total`)).toMatchObject({ totalSeconds: 60 });
    });
  });
});

test('L08 relatório do membro não deve expor horas de pessoa ou projeto sem acesso', async ({ page, request }) => {
  let forbidden: { projects: string[]; otherUsers: string[] } | undefined;
  await withTimeFactory(page, request, async f => {
    const date = await today(page); const task = await f.task();
    await f.manual(task.id, `${date}T11:00:00-03:00`, `${date}T11:02:00-03:00`);
    await withRestrictedTime(f, date, async ({ task: restricted, name }) => {
      expect((await f.api(`/api/TimeEntries/work-item/${restricted.id}`)).status()).toBe(404);
      const report = await f.get<{ byResponsible: Array<{ userId: string; projects: Array<{ projectName: string }> }> }>(`/api/reports/hours?from=${date}&to=${date}`);
      const own = report.byResponsible.find(person => person.userId === f.person.id);
      expect(own).toBeDefined();
      const project = await f.boards.get<{ name: string }>(`/api/projects/${f.boards.projectId}`);
      expect(own!.projects.map(value => value.projectName)).toContain(project.name);
      forbidden = { projects: report.byResponsible.flatMap(person => person.projects.map(value => value.projectName)).filter(value => value === name),
        otherUsers: report.byResponsible.filter(person => person.userId !== f.person.id).map(person => person.userId) };
    });
  });
  expect(forbidden).toEqual({ projects: [], otherUsers: [] });
});

test('L08 períodos: apontamento sobreposto deve ser recusado sem aumentar o total', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); await f.manual(task.id, '2026-10-12T09:00:00-03:00', '2026-10-12T09:01:01-03:00');
    const refused = await f.api('/api/TimeEntries/manual', 'POST', {
      workItemId: task.id, startedAt: '2026-10-12T09:00:30-03:00', endedAt: '2026-10-12T09:01:30-03:00',
    });
    const evidence = { status: refused.status(), count: (await entries(f, task.id)).length, seconds: (await total(f, task.id)).totalSeconds };
    expect(evidence).toEqual({ status: 400, count: 1, seconds: 61 });
    expect((await refused.json()).detail).toContain(`"${task.title}", de 12/10/2026 09:00 às 09:01:01.`);
  });
});

test('L08 períodos: conflito no lançamento manual aparece junto ao campo e o horário vizinho é aceito', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); const other = await f.task();
    await f.manual(other.id, '2026-10-12T09:00:00-03:00', '2026-10-12T10:00:00-03:00');
    await openTask(page, f, task.id);
    const start = drawer(page).getByLabel('Início do apontamento', { exact: true });
    const end = drawer(page).getByLabel('Fim do apontamento', { exact: true });
    const submit = async () => {
      const response = responseTo(page, 'POST', '/api/TimeEntries/manual');
      await drawer(page).getByRole('button', { name: 'Registrar manualmente', exact: true }).click();
      return (await response).status();
    };
    await start.fill('2026-10-12T09:59'); await end.fill('2026-10-12T10:30');
    expect(await submit()).toBe(400);
    await expect(drawer(page).getByRole('alert')).toHaveText(`Este período se sobrepõe ao seu apontamento na tarefa "${other.title}", `
      + 'de 12/10/2026 09:00 às 10:00. Escolha outro horário ou corrija esse apontamento.');
    await expect(start).toHaveAttribute('aria-invalid', 'true');
    await expect(end).toHaveValue('2026-10-12T10:30');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await entries(f, task.id)).toEqual([]);

    await start.fill('2026-10-12T10:00');
    expect(await submit()).toBe(201);
    await expect(drawer(page).getByRole('alert')).toHaveCount(0);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 1800 });
  });
});

test('L08 períodos: corrigir não conflita consigo, recusa invadir outro e conserva o registro', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const date = await today(page); const task = await f.task(); const other = await f.task();
    const entry = await f.manual(task.id, `${date}T09:00:00-03:00`, `${date}T09:10:00-03:00`);
    await f.manual(other.id, `${date}T09:30:00-03:00`, `${date}T09:40:00-03:00`);
    const modal = await openDay(page, f, date);
    const row = modal.locator('article').filter({ hasText: '09:10:00' });
    await row.getByRole('button', { name: /^Alterar apontamento/ }).click();
    const save = async (end: string) => {
      await modal.getByLabel('Novo fim', { exact: true }).fill(`${date}T${end}`);
      const saved = responseTo(page, 'PUT', `/api/TimeEntries/${entry.id}`);
      await modal.getByRole('button', { name: 'Salvar apontamento', exact: true }).click();
      return (await saved).status();
    };
    expect(await save('09:31')).toBe(400);
    await expect(modal.getByRole('alert')).toContainText(`"${other.title}", de ${date.split('-').reverse().join('/')} 09:30 às 09:40.`);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 600 });
    expect(await save('09:30')).toBe(200);
    await expect(modal).toContainText('0h30');
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 1800 });
  });
});

test('L08 períodos: ajuste do dia sugere horário livre e avisa quando o escolhido conflita', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const date = await today(page); const task = await f.task();
    await f.manual(task.id, `${date}T00:00:00-03:00`, `${date}T00:01:00-03:00`);
    const modal = await openDay(page, f, date);
    await expect(modal).toContainText('0h01');
    await modal.getByRole('combobox', { name: 'Tarefa', exact: true }).selectOption(task.id);
    await modal.getByRole('spinbutton', { name: 'Minutos a adicionar' }).fill('5');
    const start = modal.getByLabel('Início (horário de Brasília)', { exact: true });
    await start.fill('00:00');
    const refused = responseTo(page, 'POST', '/api/TimeEntries/manual');
    await modal.getByRole('button', { name: 'Adicionar', exact: true }).click();
    expect((await refused).status()).toBe(400);
    await expect(modal.getByRole('alert')).toContainText(`"${task.title}", de ${date.split('-').reverse().join('/')} 00:00 às 00:01.`);
    await expect(start).toHaveAttribute('aria-invalid', 'true');
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 60 });
    await start.fill('00:01');
    const created = responseTo(page, 'POST', '/api/TimeEntries/manual');
    await modal.getByRole('button', { name: 'Adicionar', exact: true }).click();
    expect((await created).status()).toBe(201);
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 360 });
  });
});

test('L08 períodos: cronômetro em andamento recusa manual por cima e parar conserva as horas', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); const other = await f.task();
    const timer = await f.start(task.id); const started = Date.parse(timer.startedAt);
    const post = (from: number, to: number) => f.api('/api/TimeEntries/manual', 'POST', {
      workItemId: other.id, startedAt: new Date(from).toISOString(), endedAt: new Date(to).toISOString() });
    const refused = await post(started - 60_000, started + 60_000);
    expect(refused.status()).toBe(400);
    expect((await refused.json()).detail).toContain(`cronômetro em andamento na tarefa "${task.title}"`);
    expect((await post(started - 60_000, started)).status()).toBe(201);
    const switched = await f.start(other.id);
    const previous = (await entries(f, task.id))[0];
    expect(previous.id).toBe(timer.id);
    expect(Date.parse(previous.endedAt!)).toBeLessThanOrEqual(Date.parse(switched.startedAt));
    await openTask(page, f, other.id);
    exactInterval(await toggle(page, 'stop'));
    expect(await entries(f, other.id)).toHaveLength(2);
  });
});

test('L08 períodos: cronômetro não inicia dentro de apontamento e a tela explica', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); const other = await f.task(); const now = Date.now();
    await f.manual(other.id, new Date(now - 600_000).toISOString(), new Date(now + 600_000).toISOString());
    await openTask(page, f, task.id);
    const response = responseTo(page, 'POST', '/api/TimeEntries/start');
    await drawer(page).getByRole('button', { name: 'Iniciar cronômetro', exact: true }).click();
    expect((await response).status()).toBe(400);
    await expect(drawer(page).getByRole('alert')).toContainText(`O horário atual se sobrepõe ao seu apontamento na tarefa "${other.title}"`);
    expect((await f.api('/api/TimeEntries/running')).status()).toBe(204);
    expect(await entries(f, task.id)).toEqual([]);
  });
});

test('L08 períodos: gravações simultâneas só deixam uma passar; outra pessoa não conflita', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const tasks = [await f.task(), await f.task()]; const person = await f.boards.member();
    const body = (id: string) => ({ workItemId: id, startedAt: '2026-10-12T09:00:00-03:00', endedAt: '2026-10-12T10:00:00-03:00' });
    const statuses = await Promise.all(Array.from({ length: 8 }, async (_, index) =>
      (await f.api('/api/TimeEntries/manual', 'POST', body(tasks[index % 2].id))).status()));
    expect(statuses.sort()).toEqual([201, ...Array<number>(7).fill(400)]);
    expect((await entries(f, tasks[0].id)).length + (await entries(f, tasks[1].id)).length).toBe(1);
    expect((await f.boards.api('/api/TimeEntries/manual', 'POST', body(tasks[0].id), person)).status()).toBe(201);

    const timers = await Promise.all(Array.from({ length: 6 }, (_, index) =>
      f.api('/api/TimeEntries/start', 'POST', { workItemId: tasks[index % 2].id })));
    expect(timers.map(response => response.status())).toEqual(Array<number>(6).fill(200));
    const open = [...await entries(f, tasks[0].id), ...await entries(f, tasks[1].id)].filter(entry => entry.endedAt === null);
    expect(open).toHaveLength(1);
  });
});

test('L08 Brasília: diário divide o intervalo na meia-noite local', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); await f.manual(task.id, '2026-10-12T23:59:30-03:00', '2026-10-13T00:00:30-03:00');
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 60 });
    const monday = await f.get<DayTime[]>('/api/me/time/daily-by-task?date=2026-10-12');
    const tuesday = await f.get<DayTime[]>('/api/me/time/daily-by-task?date=2026-10-13');
    expect([monday, tuesday].map(day => day.filter(entry => entry.workItemId === task.id)
      .reduce((sum, entry) => sum + entry.seconds, 0))).toEqual([30, 30]);
  });
});

test('L08 Brasília: semana divide o intervalo na meia-noite local', async ({ page, request }) => {
  await withTimeFactory(page, request, async f => {
    const task = await f.task(); await f.manual(task.id, '2026-10-12T23:59:30-03:00', '2026-10-13T00:00:30-03:00');
    expect(await total(f, task.id)).toMatchObject({ totalSeconds: 60 });
    const weekly = await f.get<WeeklyTime>('/api/TimeEntries/my/weekly?weekStart=2026-10-12');
    expect(weekly.weekStart).toBe('2026-10-12');
    expect(weekly.days).toHaveLength(7);
    expect(weekly.days.slice(0, 2).map(day => day.totalSeconds)).toEqual([30, 30]);
  });
});
