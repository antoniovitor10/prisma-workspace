import styled from 'styled-components';

export const Panel = styled.section`min-width:0;overflow:hidden;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.card};background:${({theme})=>theme.color.surface};box-shadow:${({theme})=>theme.shadow.sm};`;
export const PanelHeader = styled.header`
  display:flex;align-items:center;gap:9px;min-height:58px;padding:12px 16px;border-bottom:1px solid ${({theme})=>theme.color.border};
  .title{min-width:0;}h2{font-size:14px;letter-spacing:-.01em;}p{margin-top:3px;color:${({theme})=>theme.color.textMuted};font-size:11.5px;}
  >svg{flex:0 0 auto;}
  >button{display:flex;align-items:center;gap:5px;margin-left:auto;color:${({theme})=>theme.color.brand};font-size:12px;font-weight:800;}
`;
export const Empty = styled.div`display:grid;min-height:170px;place-items:center;padding:28px;color:${({theme})=>theme.color.textMuted};font-size:13px;text-align:center;`;

/** Conjunto de ações à direita do cabeçalho; no celular desce para a própria linha. */
export const PanelTools = styled.div`display:flex;flex:0 0 auto;align-items:center;gap:8px;margin-left:auto;`;
export const PanelAction = styled.button`
  display:inline-flex;min-height:40px;flex:0 0 auto;align-items:center;gap:6px;padding:0 12px;border:1px solid ${({theme})=>theme.color.border};
  border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.surface};color:${({theme})=>theme.color.brandAccessible};
  font-size:${({theme})=>theme.fontSize.xs};font-weight:800;text-decoration:none;white-space:nowrap;
  &:hover{border-color:${({theme})=>theme.color.brand};}
`;
export const PanelMessage = styled.div`display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:16px;color:${({theme})=>theme.color.text};font-size:13px;line-height:1.5;`;
