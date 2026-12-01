import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { AppThemeProvider } from '../styles/ThemeMode';
import { ApiRequestError, api } from '../services/api';
import { Auth } from './Auth';

const password = `Aa1!${crypto.randomUUID()}`;
const link = '/auth?mode=reset-password&userId=pessoa&token=codigo-do-email';
// JWT de mentira, só para o navegador considerar que existe uma sessão aberta.
const session = (userId: string) => `h.${btoa(JSON.stringify({ sub: userId }))}.s`;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', link);
  vi.spyOn(api, 'getSetupStatus').mockResolvedValue({ initialized: true, setupAvailable: false });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

const show = () => render(<AppThemeProvider><Auth /></AppThemeProvider>);
function fill(value = password, confirmation = value) {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value } });
  fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: confirmation } });
  fireEvent.submit(screen.getByLabelText('Nova senha').closest('form')!);
}

describe('Redefinição de senha pelo link do e-mail', () => {
  it('não pede e-mail, envia o código do link e volta ao login sem o código na URL', async () => {
    const reset = vi.spyOn(api, 'resetPassword').mockResolvedValue(null);
    show();
    expect(screen.getByRole('heading', { name: 'Nova senha' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: /e-mail/i })).not.toBeInTheDocument();
    fill();
    await waitFor(() => expect(reset).toHaveBeenCalledWith('pessoa', 'codigo-do-email', password));
    expect(await screen.findByRole('status')).toHaveTextContent('Senha redefinida. Entre com a nova senha.');
    expect(screen.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
    expect(window.location.search).toBe('');
  });

  it('recusa senhas diferentes sem chamar a API', async () => {
    const reset = vi.spyOn(api, 'resetPassword');
    show();
    fill(password, `${password}x`);
    expect(await screen.findByRole('alert')).toHaveTextContent('As senhas não coincidem.');
    expect(reset).not.toHaveBeenCalled();
  });

  it('link vencido explica e leva a pedir outro', async () => {
    vi.spyOn(api, 'resetPassword').mockRejectedValue(new ApiRequestError(400, null,
      'Este link é inválido ou já expirou. Peça um novo link para redefinir a senha.'));
    show();
    fill();
    expect(await screen.findByRole('alert')).toHaveTextContent('Este link é inválido ou já expirou');
    fireEvent.click(screen.getByRole('button', { name: 'Pedir um novo link' }));
    expect(screen.getByLabelText('E-mail para recuperação')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('link incompleto não mostra o formulário', () => {
    window.history.replaceState({}, '', '/auth?mode=reset-password&userId=pessoa');
    show();
    expect(screen.getByRole('alert')).toHaveTextContent('Este link está incompleto');
    expect(screen.queryByRole('button', { name: 'Redefinir senha' })).not.toBeInTheDocument();
  });

  it('convite vencido guardado no navegador não atrapalha nem prende a pessoa depois', async () => {
    localStorage.setItem('pendingInvite', 'convite-velho');
    const preview = vi.spyOn(api, 'previewInvitation').mockRejectedValue(new Error('Convite expirado ou indisponível.'));
    vi.spyOn(api, 'resetPassword').mockResolvedValue(null);
    show();
    expect(preview).not.toHaveBeenCalled();
    expect(screen.queryByText(/convite/i)).not.toBeInTheDocument();
    fill();
    expect(await screen.findByRole('status')).toHaveTextContent('Senha redefinida.');
    await waitFor(() => expect(localStorage.getItem('pendingInvite')).toBeNull());
    expect(screen.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Entrar →' })).toBeEnabled();
  });

  it('abre o link com a sessão de outra conta, avisa e encerra essa sessão ao concluir', async () => {
    api.setToken(session('outra-pessoa'));
    vi.spyOn(api, 'resetPassword').mockResolvedValue(null);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Nova senha' })).toBeVisible();
    expect(screen.getByText(/Há outra conta aberta neste navegador/)).toBeVisible();
    fill();
    expect(await screen.findByRole('status')).toHaveTextContent('Senha redefinida.');
    expect(api.getToken()).toBeNull();
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([`${api.baseUrl}/api/auth/logout`]);
  });

  it('e-mail sem conta confirmada recebe a orientação da API no login', async () => {
    window.history.replaceState({}, '', '/login');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      type: 'email_not_confirmed', title: 'Confirmação pendente', detail: 'Confirme seu e-mail antes de entrar.',
    }), { status: 401 }));
    show();
    fireEvent.change(screen.getByLabelText('E-mail corporativo'), { target: { value: 'ana@example.test' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar →' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirme seu e-mail antes de entrar.');
  });
});

describe('chamadas anônimas de autenticação', () => {
  it('não levam a sessão nem a organização guardadas no navegador', async () => {
    api.setToken(session('outra-pessoa'));
    api.setOrganizationId('11111111-1111-4111-8111-111111111111');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    await api.resetPassword('pessoa', 'codigo', password);
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.has('Authorization')).toBe(false);
    expect(headers.has('X-Organization-Id')).toBe(false);
  });

  it('um 401 delas mostra a mensagem da API e não derruba a sessão existente', async () => {
    api.setToken(session('outra-pessoa'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
      JSON.stringify({ detail: 'E-mail ou senha inválidos.' }), { status: 401 }));
    await expect(api.login('ana@example.test', password)).rejects.toThrow('E-mail ou senha inválidos.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(api.getToken()).not.toBeNull();
  });
});
