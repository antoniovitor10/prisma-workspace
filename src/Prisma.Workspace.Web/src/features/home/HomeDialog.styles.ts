import * as Dialog from '@radix-ui/react-dialog';
import styled from 'styled-components';

/** Diálogo dos ajustes do Início: cabe no celular e rola por dentro. */
export const HomeDialogOverlay = styled(Dialog.Overlay)`position:fixed;inset:0;z-index:1000;background:rgba(15, 23, 42, 0.45);`;
export const HomeDialogContent = styled(Dialog.Content)`
  position:fixed;z-index:1001;top:50%;left:50%;display:flex;width:min(520px,calc(100% - 32px));max-height:calc(100dvh - 32px);
  flex-direction:column;gap:14px;padding:20px;transform:translate(-50%,-50%);border:1px solid ${({ theme }) => theme.color.border};
  border-radius:${({ theme }) => theme.radius.card};background:${({ theme }) => theme.color.surface};color:${({ theme }) => theme.color.text};box-shadow:${({ theme }) => theme.shadow.lg};
  h2{font-size:${({ theme }) => theme.fontSize.lg};}
  >p{color:${({ theme }) => theme.color.textMutedAccessible};font-size:${({ theme }) => theme.fontSize.sm};line-height:1.5;}
`;
export const HomeDialogActions = styled.div`
  display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;
  button{min-height:44px;padding:0 16px;border:1px solid ${({ theme }) => theme.color.border};border-radius:${({ theme }) => theme.radius.md};color:${({ theme }) => theme.color.text};font-size:${({ theme }) => theme.fontSize.sm};font-weight:700;}
  button:hover{border-color:${({ theme }) => theme.color.brand};}
  button[data-primary]{border-color:transparent;background:${({ theme }) => theme.color.brandControlBackground};color:${({ theme }) => theme.color.onBrand};}
`;
