import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { theme } from '../styles/theme';
import { ProjectWiki } from './ProjectWiki';

let html: string;
const nodes = ['1', '2'].map((id, index) => ({
  id: `page-${id}`, parentPageId: null, title: `Página ${id}`, position: index,
  updatedAt: '2026-12-01T12:00:00Z', lockedByOther: false,
}));

beforeEach(() => {
  html = '<p>versão antiga</p>';
  vi.spyOn(api, 'getWikiTree').mockResolvedValue(nodes);
  vi.spyOn(api, 'getWikiPage').mockImplementation(async (_project: string, id: string) => ({
    id, projectId: 'project-1', parentPageId: null, title: id === 'page-1' ? 'Página 1' : 'Página 2',
    contentHtml: id === 'page-1' ? html : '<p>outra</p>', updatedAt: '2026-12-01T12:00:00Z', updatedByName: 'Ana', canEdit: true,
    lock: { lockedByUserId: null, lockedByName: null, lockedAt: null, lockedByOther: false },
  }));
  vi.spyOn(api, 'getWikiPageLinks').mockResolvedValue([]);
  vi.spyOn(api, 'getWikiAttachments').mockResolvedValue([]);
  vi.spyOn(api, 'acquireWikiLock').mockResolvedValue(undefined);
  vi.spyOn(api, 'releaseWikiLock').mockResolvedValue(undefined);
  vi.spyOn(api, 'getWikiHistory').mockResolvedValue([{ id: 'rev-1', authorName: 'Ana', updatedAt: '2026-12-01T11:00:00Z', isCurrent: false }]);
  vi.spyOn(api, 'getWikiRevision').mockResolvedValue({ id: 'rev-1', contentHtml: '<p>prévia</p>' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderWiki() {
  // Mesmo staleTime do aplicativo: era ele que servia o texto antigo na volta.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15_000 } } });
  return render(
    <MemoryRouter initialEntries={['/projects/project-1/wiki/page-1']}>
      <QueryClientProvider client={client}>
        <ThemeProvider theme={theme}>
          <Routes>
            <Route element={<Outlet context={{ project: { id: 'project-1' } }} />}>
              <Route path="/projects/:projectId/wiki/:pageId" element={<ProjectWiki />} />
            </Route>
          </Routes>
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it('reabrir a página mostra o texto atual do servidor, não o do cache', async () => {
  renderWiki();
  expect(await screen.findByText('versão antiga')).toBeInTheDocument();
  html = '<p>versão nova</p>';
  fireEvent.click(screen.getByText('Página 2'));
  expect(await screen.findByText('outra')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Página 1'));
  expect(await screen.findByText('versão nova')).toBeInTheDocument();
  expect(screen.queryByText('versão antiga')).not.toBeInTheDocument();
});

it('restaurar uma versão atualiza o editor aberto', async () => {
  const revert = vi.spyOn(api, 'revertWikiPage').mockImplementation(async () => { html = '<p>restaurada agora</p>'; });
  renderWiki();
  expect(await screen.findByText('versão antiga')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Histórico' }));
  fireEvent.click(await screen.findByText('Ana'));
  const restore = await screen.findByRole('button', { name: 'Restaurar esta versão' });
  await act(async () => { fireEvent.click(restore); });
  await waitFor(() => expect(screen.getByText('restaurada agora')).toBeInTheDocument());
  expect(revert).toHaveBeenCalledWith('project-1', 'page-1', 'rev-1');
});
