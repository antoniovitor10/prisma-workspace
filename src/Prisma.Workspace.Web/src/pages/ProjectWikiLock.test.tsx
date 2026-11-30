import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import { ProjectWiki } from './ProjectWiki';

const node = { id: 'page-1', parentPageId: null, title: 'Início', position: 10, updatedAt: '2026-11-30T12:00:00Z', lockedByOther: false };
const wikiPage = {
  id: 'page-1', projectId: 'project-1', parentPageId: null, title: 'Início', contentHtml: '<p>Texto</p>',
  updatedAt: '2026-11-30T12:00:00Z', updatedByName: 'Ana', canEdit: true,
  lock: { lockedByUserId: null, lockedByName: null, lockedAt: null, lockedByOther: false },
};

let calls: string[];
let finishAcquire: () => void;
let finishSave: () => void;

beforeEach(() => {
  calls = [];
  vi.spyOn(api, 'getWikiTree').mockResolvedValue([node]);
  vi.spyOn(api, 'getWikiPage').mockResolvedValue(wikiPage);
  vi.spyOn(api, 'getWikiPageLinks').mockResolvedValue([]);
  vi.spyOn(api, 'getWikiAttachments').mockResolvedValue([]);
  vi.spyOn(api, 'acquireWikiLock').mockImplementation(() => {
    calls.push('trava');
    return new Promise((resolve) => { finishAcquire = () => resolve(undefined); });
  });
  vi.spyOn(api, 'saveWikiContent').mockImplementation(() => {
    calls.push('salva');
    return new Promise((resolve) => { finishSave = () => resolve(undefined); });
  });
  vi.spyOn(api, 'releaseWikiLock').mockImplementation(async () => { calls.push('libera'); });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openWiki() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <MemoryRouter initialEntries={['/wiki/page-1']}>
      <QueryClientProvider client={client}>
        <ThemeProvider theme={theme}>
          <Routes>
            <Route element={<Outlet context={{ project: { id: 'project-1' } }} />}>
              <Route path="/wiki/:pageId" element={<ProjectWiki />} />
            </Route>
          </Routes>
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(calls).toEqual(['trava']));
  return view;
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 20); });

describe('trava da Wiki', () => {
  it('sair da página espera a trava terminar antes de liberar e não grava sem edição', async () => {
    const view = await openWiki();
    view.unmount();
    await settle();
    expect(calls).toEqual(['trava']);

    finishAcquire();
    await waitFor(() => expect(calls).toEqual(['trava', 'libera']));
  });

  it('sair com edição pendente grava e só depois libera, uma chamada por vez', async () => {
    const view = await openWiki();
    fireEvent.click(await screen.findByRole('button', { name: 'Citação' }));
    view.unmount();
    await settle();
    expect(calls).toEqual(['trava']);

    finishAcquire();
    await waitFor(() => expect(calls).toEqual(['trava', 'salva']));
    await settle();
    expect(calls).toEqual(['trava', 'salva']);

    finishSave();
    await waitFor(() => expect(calls).toEqual(['trava', 'salva', 'libera']));
  });
});
