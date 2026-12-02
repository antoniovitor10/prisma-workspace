import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import styled, { css } from 'styled-components';

/**
 * Peças do detalhe da tarefa: bloco com cabeçalho próprio, grade de campos e controle.
 * O bloco já tem contorno, então o campo é leve (fundo sutil e borda fina) e só ganha
 * força no hover, no foco e no erro.
 */
export type DetailTone = 'content' | 'management' | 'support';

const toneColor = css<{ $tone?: DetailTone }>`${({ theme, $tone }) => $tone === 'content'
  ? theme.color.brandAccessible
  : $tone === 'management'
    ? `color-mix(in srgb, ${theme.color.accentViolet} 78%, ${theme.color.text})`
    : theme.color.textMutedAccessible}`;

/** O h2 fica como filho direto: é o título acessível do bloco. */
export const DetailBlock = styled.section<{ $tone?: DetailTone; $flush?: boolean }>`
  min-width:0;
  padding:${({ $flush }) => $flush ? '0' : '20px 22px 22px'};
  border:1px solid ${({ theme }) => theme.color.border};
  border-radius:${({ theme }) => theme.radius.lg};
  background:${({ theme }) => theme.color.surface};
  box-shadow:${({ theme }) => theme.shadow.sm};
  >h2{
    display:flex;align-items:center;gap:10px;margin-bottom:${({ $flush }) => $flush ? '0' : '16px'};
    padding:${({ $flush }) => $flush ? '18px 22px 12px' : '0'};
    color:${({ theme }) => theme.color.text};font-size:16px;font-weight:700;line-height:1.3;
  }
  >h2>svg{
    box-sizing:border-box;flex:0 0 auto;width:30px;height:30px;padding:7px;border-radius:${({ theme }) => theme.radius.md};
    background:color-mix(in srgb, ${toneColor} 12%, transparent);color:${toneColor};
  }
  ${({ $flush, theme }) => $flush && css`
    >section[data-description-expanded=false]{border-width:1px 0 0;border-radius:0 0 ${theme.radius.lg} ${theme.radius.lg};}
  `}
  @media(max-width:600px){
    padding:${({ $flush }) => $flush ? '0' : '16px'};
    >h2{padding:${({ $flush }) => $flush ? '16px 16px 12px' : '0'};}
  }
`;

/** Dois blocos lado a lado quando há largura; um embaixo do outro no celular. */
export const DetailPair = styled.div`
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;
  @media(max-width:860px){grid-template-columns:minmax(0,1fr);gap:14px;}
`;

export const FormGrid = styled.div<{ $columns?: 2 | 4 }>`
  display:grid;grid-template-columns:repeat(${({ $columns }) => $columns ?? 2},minmax(0,1fr));gap:18px 16px;align-items:start;
  @media(max-width:860px){grid-template-columns:repeat(2,minmax(0,1fr));}
  @media(max-width:540px){grid-template-columns:minmax(0,1fr);}
`;

const chevron = (color: string) => `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${color}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><path d='m6 9 6 6 6-6'/></svg>`)}")`;

const fieldControl = css`
  width:100%;min-width:0;min-height:44px;padding:10px 12px;
  border:1px solid ${({ theme }) => theme.color.fieldBorder};border-radius:${({ theme }) => theme.radius.md};
  background-color:${({ theme }) => theme.color.surfaceSubtle};color:${({ theme }) => theme.color.text};
  color-scheme:${({ theme }) => theme.mode};
  font-family:${({ theme }) => theme.font.body};font-size:14.5px;font-weight:500;line-height:1.45;letter-spacing:normal;text-transform:none;
  outline:2px solid transparent;outline-offset:1px;
  transition:border-color .15s ease,box-shadow .15s ease,background-color .15s ease;
  &::placeholder{color:${({ theme }) => theme.color.textMutedAccessible};font-weight:400;opacity:1;}
  &:hover:not(:disabled):not([readonly]){border-color:${({ theme }) => theme.color.brandAccessible};}
  &:focus{
    border-color:${({ theme }) => theme.color.brandAccessible};background-color:${({ theme }) => theme.color.surface};
    box-shadow:0 0 0 3px color-mix(in srgb, ${({ theme }) => theme.color.brandAccessible} 24%, transparent);
  }
  &[aria-invalid=true]{border-color:${({ theme }) => theme.color.danger};}
  &[aria-invalid=true]:focus{box-shadow:0 0 0 3px color-mix(in srgb, ${({ theme }) => theme.color.danger} 22%, transparent);}
  &:is(input,select):not([multiple]){height:44px;}
  &[readonly]{border:1px dashed ${({ theme }) => theme.color.borderStrong};background-color:${({ theme }) => theme.color.neutral[100]};color:${({ theme }) => theme.color.textMutedAccessible};cursor:default;}
  &:disabled{border-style:dashed;background-color:${({ theme }) => theme.color.neutral[100]};color:${({ theme }) => theme.color.textMutedAccessible};opacity:1;cursor:not-allowed;}
  &:is(select):not([multiple]){
    appearance:none;padding-right:38px;text-overflow:ellipsis;
    background-image:${({ theme }) => chevron(theme.color.textMutedAccessible)};background-repeat:no-repeat;background-position:right 12px center;background-size:16px 16px;
  }
  &:is(select[multiple]){min-height:96px;}
  &:is(textarea){min-height:112px;padding:12px;line-height:1.55;resize:vertical;}
  &[type=number]{appearance:textfield;}
  &[type=number]::-webkit-inner-spin-button,&[type=number]::-webkit-outer-spin-button{appearance:none;margin:0;}
  &::-webkit-calendar-picker-indicator{margin:0;padding:2px;opacity:.75;cursor:pointer;}
  &::-webkit-datetime-edit{padding:0;}
  @media(max-width:600px){font-size:16px;}
`;

export const fieldLabel = css`
  color:${({ theme }) => theme.color.textMutedAccessible};font-size:13px;font-weight:600;line-height:1.35;letter-spacing:normal;text-transform:none;
`;

/**
 * Dá o contorno padrão aos controles que estão dentro. É a base dos rótulos e formulários do detalhe,
 * para a regra existir uma vez só; a busca com role=combobox desenha o próprio contorno.
 */
export const ControlScope = styled.div`
  input:not([type=checkbox]):not([type=file]):not([role=combobox]),textarea,select{${fieldControl}}
`;

export const Field = styled(ControlScope).attrs({ as: 'label' })<{ $wide?: boolean }>`
  display:grid;min-width:0;align-content:start;gap:6px;grid-column:${({ $wide }) => $wide ? '1/-1' : 'auto'};
  ${fieldLabel}
`;

const FieldSlot = styled.div<{ $wide?: boolean }>`display:grid;min-width:0;align-content:start;gap:6px;grid-column:${({ $wide }) => $wide ? '1/-1' : 'auto'};`;
export const fieldErrorText = css`color:color-mix(in srgb, ${({ theme }) => theme.color.danger} 72%, ${({ theme }) => theme.color.text});font-size:12.5px;font-weight:600;line-height:1.4;`;
const FieldError = styled.p`${fieldErrorText}`;

/** Aviso embaixo do campo, fora do rótulo, para não mudar o nome acessível do controle. */
export function FieldWithError({ error, errorId, wide, children }: { error?: string; errorId: string; wide?: boolean; children: ReactNode }) {
  return <FieldSlot $wide={wide}>{children}{error && <FieldError id={errorId} role="status">{error}</FieldError>}</FieldSlot>;
}

const MoreToggle = styled.button`
  display:inline-flex;min-height:36px;max-width:100%;align-items:center;gap:6px;margin:14px 0 0 -8px;padding:4px 8px;border-radius:${({ theme }) => theme.radius.md};
  color:${({ theme }) => theme.color.brandAccessible};font-size:13px;font-weight:600;text-align:left;
  small{color:${({ theme }) => theme.color.textMutedAccessible};font-size:13px;font-weight:400;}
  svg{flex:0 0 auto;transition:transform .15s ease;}
  &[aria-expanded=true] svg{transform:rotate(180deg);}
  &:hover{background:color-mix(in srgb, ${({ theme }) => theme.color.brandAccessible} 8%, transparent);}
  &:focus-visible{outline:2px solid ${({ theme }) => theme.color.brandAccessible};outline-offset:1px;}
  @media(max-width:600px){min-height:44px;}
`;
const MoreWrap = styled.div`margin-bottom:-8px;`;
const MoreContent = styled.div`margin:12px 0 8px;&[hidden]{display:none;}`;

const readOpen = (key: string) => { try { return localStorage.getItem(key) === 'open'; } catch { return false; } };

interface MoreFieldsProps {
  /** Chave local que lembra se a pessoa deixou aberto. */
  storageKey: string;
  label?: string;
  /** Quais campos estão ali, para achar sem abrir. */
  summary?: string;
  /** Há valor preenchido pela pessoa: abre sozinho para nada ficar escondido. */
  hasValue?: boolean;
  itemId: string;
  children: ReactNode;
}

export function MoreFields({ storageKey, label = 'Mais campos', summary, hasValue = false, itemId, children }: MoreFieldsProps) {
  const id = useId();
  const [open, setOpen] = useState(() => hasValue || readOpen(storageKey));
  useEffect(() => { setOpen(hasValue || readOpen(storageKey)); /* só ao trocar de tarefa */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, storageKey]);
  // O valor chega depois (a gaveta abre com o resumo do card); limpar o campo não fecha a área.
  useEffect(() => { if (hasValue) setOpen(true); }, [hasValue, itemId]);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(storageKey, next ? 'open' : 'closed'); } catch { /* preferência por navegador */ }
  };
  return <MoreWrap>
    {/* Não é <button>: num bloco somente leitura (fieldset desabilitado) ainda precisa abrir. */}
    <MoreToggle as="span" role="button" tabIndex={0} aria-expanded={open} aria-controls={id} onClick={toggle}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } }}><ChevronDown size={16} aria-hidden="true" /><span>{label}{!open && summary && <small> · {summary}</small>}</span></MoreToggle>
    <MoreContent id={id} hidden={!open}>{children}</MoreContent>
  </MoreWrap>;
}
