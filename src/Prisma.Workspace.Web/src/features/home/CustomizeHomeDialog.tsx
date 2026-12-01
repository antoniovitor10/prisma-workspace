import * as Dialog from '@radix-ui/react-dialog';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import styled from 'styled-components';
import { HomeDialogActions, HomeDialogContent, HomeDialogOverlay } from './HomeDialog.styles';
import { HOME_BLOCKS, moveHomeBlock, restoreHomeBlocks, setHomeBlockVisible, useHomePreferences, type HomeBlockId } from './homePreferences';

const Blocks = styled.ol`
  min-height:0;margin:0;padding:0;overflow-y:auto;list-style:none;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};
  li{display:flex;align-items:center;gap:8px;padding:8px 10px 8px 14px;}
  li + li{border-top:1px solid ${({ theme }) => theme.color.border};}
`;
const Toggle = styled.label`
  display:flex;min-width:0;min-height:44px;flex:1;align-items:center;gap:12px;cursor:pointer;
  input{width:18px;height:18px;flex:0 0 auto;accent-color:${({ theme }) => theme.color.brandControlBackground};cursor:pointer;}
  strong,small{display:block;}
  strong{font-size:${({ theme }) => theme.fontSize.sm};}
  small{margin-top:2px;color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.xs};line-height:1.4;}
`;
const Move = styled.button`
  display:grid;width:44px;height:44px;flex:0 0 44px;place-items:center;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};color:${({ theme }) => theme.color.text};
  &:hover:not([aria-disabled='true']){border-color:${({ theme }) => theme.color.brand};}
  &[aria-disabled='true']{cursor:not-allowed;opacity:.35;}
`;

const nameOf = (id: HomeBlockId) => HOME_BLOCKS.find(block => block.id === id)!.name;

interface Props { open: boolean; onOpenChange: (open: boolean) => void }

/** Escolha do que aparece no Início e em que ordem. Cada mudança já vale na tela. */
export function CustomizeHomeDialog({ open, onOpenChange }: Props) {
  const { order, hidden } = useHomePreferences();
  const [announcement, setAnnouncement] = useState('');

  const move = (id: HomeBlockId, direction: -1 | 1) => {
    const position = order.indexOf(id) + direction;
    if (position < 0 || position >= order.length) return;
    moveHomeBlock(id, direction);
    setAnnouncement(`${nameOf(id)} agora é o bloco ${position + 1} de ${order.length}.`);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <HomeDialogOverlay />
        <HomeDialogContent>
          <Dialog.Title>Personalizar painel</Dialog.Title>
          <Dialog.Description>Marque o que aparece no seu Início e use as setas para mudar a ordem. A escolha vale para você, neste navegador.</Dialog.Description>
          <Blocks aria-label="Blocos do Início">
            {order.map((id, index) => (
              <li key={id}>
                <Toggle>
                  <input
                    type="checkbox"
                    aria-label={nameOf(id)}
                    checked={!hidden.includes(id)}
                    onChange={event => setHomeBlockVisible(id, event.target.checked)}
                  />
                  <span><strong>{nameOf(id)}</strong><small>{HOME_BLOCKS.find(block => block.id === id)!.description}</small></span>
                </Toggle>
                {/* aria-disabled, e não disabled: nas pontas o botão não perde o foco do teclado. */}
                <Move type="button" aria-label={`Subir ${nameOf(id)}`} title="Subir" aria-disabled={index === 0} onClick={() => move(id, -1)}><ArrowUp size={16} aria-hidden="true" /></Move>
                <Move type="button" aria-label={`Descer ${nameOf(id)}`} title="Descer" aria-disabled={index === order.length - 1} onClick={() => move(id, 1)}><ArrowDown size={16} aria-hidden="true" /></Move>
              </li>
            ))}
          </Blocks>
          <span className="sr-only" aria-live="polite">{announcement}</span>
          <HomeDialogActions>
            <button type="button" onClick={() => { restoreHomeBlocks(); setAnnouncement('Painel de volta ao padrão.'); }}>Restaurar padrão</button>
            <Dialog.Close data-primary="">Concluir</Dialog.Close>
          </HomeDialogActions>
        </HomeDialogContent>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
