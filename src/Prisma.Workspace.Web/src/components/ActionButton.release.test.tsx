import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ThemeProvider } from 'styled-components';
import { afterEach, expect, it, vi } from 'vitest';
import { theme } from '../styles/theme';
import { ActionButton } from './ActionButton';

afterEach(cleanup);

it('aceita o clique assim que a espera sai da tela', async () => {
  const send = vi.fn();
  let finish = () => undefined as void;
  function Harness() {
    const [loading, setLoading] = useState(false);
    finish = () => setLoading(false);
    return <ActionButton loading={loading} onClick={() => { send(); setLoading(true); }}>Enviar</ActionButton>;
  }
  render(<ThemeProvider theme={theme}><Harness /></ThemeProvider>);
  const button = screen.getByRole('button', { name: 'Enviar' });
  fireEvent.click(button);
  expect(button.getAttribute('aria-busy')).toBe('true');

  // O observador roda logo depois do commit, antes dos efeitos passivos do React.
  const clicked = new Promise<void>(resolve => {
    new MutationObserver((_, observer) => {
      if (button.hasAttribute('aria-busy')) return;
      observer.disconnect();
      button.click();
      resolve();
    }).observe(button, { attributes: true, attributeFilter: ['aria-busy'] });
  });
  setTimeout(() => finish(), 0);
  await clicked;
  expect(send).toHaveBeenCalledTimes(2);
});
