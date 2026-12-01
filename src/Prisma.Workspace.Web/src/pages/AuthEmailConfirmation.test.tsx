import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppThemeProvider } from '../styles/ThemeMode';
import { ApiRequestError, api } from '../services/api';
import { Auth } from './Auth';

const password = `Aa1!${crypto.randomUUID()}`;
const resendName = 'Reenviar e-mail de confirmação';

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/login');
  vi.spyOn(api, 'getSetupStatus').mockResolvedValue({ initialized: true, setupAvailable: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });

const show = () => render(<AppThemeProvider><Auth /></AppThemeProvider>);
const resendButton = () => screen.getByRole('button', { name: resendName });

function signIn() {
  fireEvent.change(screen.getByLabelText('E-mail corporativo'), { target: { value: 'ana@example.test' } });
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar →' }));
}

async function refusedLogin() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
    type: 'email_not_confirmed', title: 'Confirmação pendente', detail: 'Confirme seu e-mail antes de entrar.',
  }), { status: 401 }));
  show();
  signIn();
  expect(await screen.findByRole('alert')).toHaveTextContent('Confirme seu e-mail antes de entrar.');
}

describe('Login recusado por e-mail não confirmado', () => {
  it('oferece o reenvio, mostra o resultado e libera de novo depois da espera', async () => {
    await refusedLogin();
    const resend = vi.spyOn(api, 'resendConfirmation').mockResolvedValue({ accepted: true });
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(resendButton()); });
    expect(resend).toHaveBeenCalledWith('ana@example.test');
    expect(screen.getByRole('status')).toHaveTextContent('Se houver uma conta aguardando confirmação');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(resendButton()).toBeDisabled();
    expect(screen.getByText('Você pode reenviar de novo em 30 s.')).toBeVisible();
    for (let second = 0; second < 30; second += 1) await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(resendButton()).toBeEnabled();
    await act(async () => { fireEvent.click(resendButton()); });
    expect(resend).toHaveBeenCalledTimes(2);
  });

  it('mostra o erro do reenvio e deixa tentar de novo', async () => {
    await refusedLogin();
    vi.spyOn(api, 'resendConfirmation').mockRejectedValue(new ApiRequestError(429, null, 'Aguarde antes de tentar novamente.'));
    fireEvent.click(resendButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Aguarde antes de tentar novamente.'));
    expect(resendButton()).toBeEnabled();
  });

  it('falha de rede vira mensagem em português', async () => {
    await refusedLogin();
    vi.spyOn(api, 'resendConfirmation').mockRejectedValue(new TypeError('Failed to fetch'));
    fireEvent.click(resendButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível enviar agora.'));
  });

  it('senha errada não oferece o reenvio', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      type: 'invalid_credentials', detail: 'E-mail ou senha inválidos.',
    }), { status: 401 }));
    show();
    signIn();
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha inválidos.');
    expect(screen.queryByRole('button', { name: resendName })).not.toBeInTheDocument();
  });
});

describe('Cadastro concluído', () => {
  async function register(result: unknown) {
    vi.spyOn(api, 'register').mockResolvedValue(result);
    show();
    fireEvent.click(screen.getByRole('button', { name: 'registre-se' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome completo' }), { target: { value: 'Ana Alves' } });
    fireEvent.change(screen.getByLabelText('E-mail corporativo'), { target: { value: 'ana@example.test' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await screen.findByRole('button', { name: resendName });
  }

  it('com e-mail enviado, orienta e oferece o reenvio para o mesmo e-mail', async () => {
    await register({ requiresEmailConfirmation: true, confirmationEmailSent: true });
    expect(screen.getByRole('status')).toHaveTextContent('Cadastro criado. Confirme o e-mail enviado antes de entrar.');
    const resend = vi.spyOn(api, 'resendConfirmation').mockResolvedValue({ accepted: true });
    fireEvent.click(resendButton());
    await waitFor(() => expect(resend).toHaveBeenCalledWith('ana@example.test'));
  });

  it('quando o envio falha, não diz que enviou', async () => {
    await register({ requiresEmailConfirmation: true, confirmationEmailSent: false });
    expect(screen.getByRole('alert')).toHaveTextContent('Cadastro criado, mas não conseguimos enviar o e-mail de confirmação.');
    expect(screen.queryByText(/Confirme o e-mail enviado/)).not.toBeInTheDocument();
  });
});

describe('Link de confirmação', () => {
  const link = '/auth?mode=confirm-email&userId=pessoa&token=codigo';

  it('inválido ou vencido: pede só o e-mail e reenvia, sem formulário de login', async () => {
    window.history.replaceState({}, '', link);
    vi.spyOn(api, 'confirmEmail').mockRejectedValue(new ApiRequestError(400, null,
      'Este link de confirmação é inválido ou já expirou.'));
    const login = vi.spyOn(api, 'login');
    const resend = vi.spyOn(api, 'resendConfirmation').mockResolvedValue({ accepted: true });
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('Este link de confirmação é inválido ou já expirou.');
    expect(screen.getByRole('heading', { name: 'Confirmar e-mail' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Entrar/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Senha')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('E-mail da conta'), { target: { value: 'ana@example.test' } });
    fireEvent.click(resendButton());
    await waitFor(() => expect(resend).toHaveBeenCalledWith('ana@example.test'));
    expect(await screen.findByRole('status')).toHaveTextContent('Se houver uma conta aguardando confirmação');
    expect(resendButton()).toBeDisabled();
    expect(login).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar para o login' }));
    expect(screen.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
    expect(window.location.search).toBe('');
  });

  it('incompleto: explica e permite o reenvio sem chamar a confirmação', () => {
    window.history.replaceState({}, '', '/auth?mode=confirm-email&userId=pessoa');
    const confirm = vi.spyOn(api, 'confirmEmail');
    show();
    expect(screen.getByRole('alert')).toHaveTextContent('Este link de confirmação está incompleto.');
    expect(screen.getByLabelText('E-mail da conta')).toBeVisible();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('enquanto confirma não mostra formulário; confirmado, volta ao login', async () => {
    window.history.replaceState({}, '', link);
    let finish: (value: null) => void = () => undefined;
    vi.spyOn(api, 'confirmEmail').mockReturnValue(new Promise(resolve => { finish = resolve; }));
    show();
    expect(screen.getByRole('status')).toHaveTextContent('Confirmando seu e-mail...');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await act(async () => { finish(null); });
    expect(screen.getByRole('status')).toHaveTextContent('E-mail confirmado. Você já pode entrar.');
    expect(screen.getByRole('button', { name: 'Entrar →' })).toBeEnabled();
  });
});

describe('Senha redefinida em conta sem e-mail confirmado', () => {
  async function reset(result: unknown) {
    window.history.replaceState({}, '', '/auth?mode=reset-password&userId=pessoa&token=codigo');
    vi.spyOn(api, 'resetPassword').mockResolvedValue(result);
    show();
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: password } });
    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Redefinir senha' }));
    return screen.findByRole('status');
  }

  it('orienta a confirmar e avisa que o novo link já foi enviado', async () => {
    const status = await reset({ requiresEmailConfirmation: true, confirmationEmailSent: true });
    expect(status).toHaveTextContent('Falta confirmar seu e-mail: abra o novo link que enviamos antes de entrar.');
    const resend = vi.spyOn(api, 'resendConfirmation');
    fireEvent.click(resendButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Informe seu e-mail');
    expect(resend).not.toHaveBeenCalled();
  });

  it('não afirma o envio que falhou', async () => {
    const status = await reset({ requiresEmailConfirmation: true, confirmationEmailSent: false });
    expect(status).toHaveTextContent('não conseguimos enviar o novo link agora');
    expect(resendButton()).toBeEnabled();
  });

  it('conta confirmada segue sem falar de confirmação', async () => {
    const status = await reset(null);
    expect(status).toHaveTextContent('Senha redefinida. Entre com a nova senha.');
    expect(screen.queryByRole('button', { name: resendName })).not.toBeInTheDocument();
  });
});

it('o login não oferece "Manter conectado", que não tinha efeito', () => {
  show();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Esqueceu sua senha?' })).toBeVisible();
});
