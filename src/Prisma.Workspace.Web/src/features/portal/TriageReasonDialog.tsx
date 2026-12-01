import * as Dialog from '@radix-ui/react-dialog';
import { useState, type FormEvent } from 'react';
import styled from 'styled-components';
import { ActionButton } from '../../components/ActionButton';

const Overlay = styled(Dialog.Overlay)`
  position: fixed; inset: 0; z-index: 60;
  background: ${({ theme }) => `color-mix(in srgb, ${theme.color.neutral[900]} 45%, transparent)`};
`;
const Card = styled(Dialog.Content)`
  position: fixed; left: 50%; top: 50%; z-index: 61; transform: translate(-50%, -50%);
  display: grid; width: min(480px, calc(100% - 32px)); max-height: calc(100dvh - 32px); overflow-y: auto;
  gap: ${({ theme }) => theme.space[4]}; padding: ${({ theme }) => theme.space[6]};
  border: 1px solid ${({ theme }) => theme.color.border}; border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.surface}; color: ${({ theme }) => theme.color.text};
  box-shadow: ${({ theme }) => theme.shadow.lg};
  h2 { font-size: ${({ theme }) => theme.fontSize.lg}; }
  p { color: ${({ theme }) => theme.color.textMutedAccessible}; font-size: ${({ theme }) => theme.fontSize.sm}; line-height: 1.5; }
  p[role='alert'] { color: ${({ theme }) => theme.color.danger}; }
  label { display: grid; gap: 6px; font-size: ${({ theme }) => theme.fontSize.sm}; font-weight: ${({ theme }) => theme.fontWeight.bold}; }
  textarea {
    width: 100%; min-height: 120px; padding: 10px 12px; resize: vertical; font: inherit; font-weight: 400;
    border: 1px solid ${({ theme }) => theme.color.borderStrong}; border-radius: ${({ theme }) => theme.radius.md};
    background: ${({ theme }) => theme.color.surface}; color: ${({ theme }) => theme.color.text};
  }
  textarea:focus-visible, button:focus-visible { outline: 2px solid ${({ theme }) => theme.color.brandAccessible}; outline-offset: 2px; }
`;
const Actions = styled.div`display: flex; flex-wrap: wrap; justify-content: flex-end; gap: ${({ theme }) => theme.space[2]};`;
const Button = styled.button<{ $primary?: boolean }>`
  display: inline-flex; min-height: 40px; align-items: center; gap: 6px; padding: 0 14px;
  border: 1px solid ${({ theme, $primary }) => ($primary ? theme.color.brand : theme.color.borderStrong)};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme, $primary }) => ($primary ? theme.color.brand : 'transparent')};
  color: ${({ theme, $primary }) => ($primary ? theme.color.onBrand : theme.color.text)};
  font-size: ${({ theme }) => theme.fontSize.sm}; font-weight: ${({ theme }) => theme.fontWeight.bold};
  &:disabled { opacity: .6; }
`;

export interface TriageReasonDialogProps {
  title: string;
  description: string;
  label: string;
  maxLength: number;
  submitLabel: string;
  loadingLabel: string;
  pending: boolean;
  error?: string;
  onSubmit: (text: string) => void;
  onClose: () => void;
}

/** Texto obrigatório de uma ação de triagem que vai para o solicitante (recusa ou pedido de informações). */
export function TriageReasonDialog({
  title, description, label, maxLength, submitLabel, loadingLabel, pending, error, onSubmit, onClose,
}: TriageReasonDialogProps) {
  const [text, setText] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() && !pending) onSubmit(text.trim());
  };
  return <Dialog.Root open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <Dialog.Portal>
      <Overlay />
      <Card asChild><form onSubmit={submit}>
        <Dialog.Title asChild><h2>{title}</h2></Dialog.Title>
        <Dialog.Description asChild><p>{description}</p></Dialog.Description>
        <label>{label}
          <textarea required maxLength={maxLength} value={text} disabled={pending}
            onChange={event => setText(event.target.value)} />
        </label>
        {error && <p role="alert">{error}</p>}
        <Actions>
          <Button type="button" onClick={onClose} disabled={pending}>Cancelar</Button>
          <Button as={ActionButton} $primary type="submit" disabled={!text.trim()} loading={pending} loadingLabel={loadingLabel}>
            {submitLabel}
          </Button>
        </Actions>
      </form></Card>
    </Dialog.Portal>
  </Dialog.Root>;
}
