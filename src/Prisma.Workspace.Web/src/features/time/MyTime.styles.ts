import styled from 'styled-components';

export const TempoGrid = styled.div`
  display: flex;
  gap: ${p => p.theme.space[3]};
  justify-content: safe center;
  align-items: flex-end;
  padding: ${p => p.theme.space[8]} ${p => p.theme.space[2]} ${p => p.theme.space[2]};
  flex-wrap: nowrap;
  overflow-x: auto;
`;

export const TempoDay = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${p => p.theme.space[2]};
  width: 84px;
  flex: 0 0 auto;
`;

export const TempoDayLabel = styled.span`
  font-size: ${p => p.theme.fontSize.xs};
  color: ${p => p.theme.color.textMuted};
  white-space: nowrap;
`;

export const TempoBarTrack = styled.div`
  position: relative;
  width: 54px;
  height: 180px;
  background: ${p => p.theme.color.neutral[100]};
  border-radius: ${p => p.theme.radius.md};
  display: flex;
  align-items: flex-end;
`;

export const TempoBarFill = styled.div<{ $pct: number; $today?: boolean }>`
  width: 100%;
  height: ${p => Math.max(p.$pct, 0)}%;
  min-height: ${p => (p.$pct > 0 ? '28px' : '0')};
  background: ${p => (p.$today ? p.theme.color.brandControlBackground : `color-mix(in srgb, ${p.theme.color.brand} 22%, ${p.theme.color.surface})`)};
  color: ${p => (p.$today ? p.theme.color.onBrand : p.theme.color.text)};
  border-radius: ${p => p.theme.radius.md};
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 6px;
  font-size: ${p => p.theme.fontSize.xs};
  font-weight: ${p => p.theme.fontWeight.bold};
  transition: height 0.3s ease;
`;

export const TempoEmptyHours = styled.span`
  position: absolute;
  bottom: 8px;
  left: 0;
  right: 0;
  text-align: center;
  font-size: ${p => p.theme.fontSize.xs};
  color: ${p => p.theme.color.textMuted};
`;

export const TempoOverBadge = styled.span`
  position: absolute;
  top: -15px;
  left: 50%;
  transform: translateX(-50%);
  background: ${p => p.theme.color.brandControlBackground};
  color: ${p => p.theme.color.onBrand};
  font-size: 13px;
  font-weight: ${p => p.theme.fontWeight.bold};
  padding: 2px 6px;
  border-radius: ${p => p.theme.radius.sm} ${p => p.theme.radius.sm} 0 0;
  white-space: nowrap;
`;

export const TempoPct = styled.span<{ $over?: boolean }>`
  font-size: ${p => p.theme.fontSize.xs};
  color: ${p => (p.$over ? p.theme.color.brandAccessible : p.theme.color.textMutedAccessible)};
  font-weight: ${p => p.theme.fontWeight.bold};
  background: ${p => p.theme.color.neutral[100]};
  padding: 2px 10px;
  border-radius: ${p => p.theme.radius.pill};
`;

export const TempoAdjust = styled.button`
  background: none;
  border: none;
  color: ${p => p.theme.color.brandAccessible};
  font-size: 15px;
  font-weight: ${p => p.theme.fontWeight.bold};
  cursor: pointer;
  padding: 2px 4px;
  &:hover { text-decoration: underline; }
`;

export const TempoTodayBadge = styled.span`
  position: absolute;
  top: -24px;
  left: 50%;
  transform: translateX(-50%);
  background: ${p => p.theme.color.brandControlBackground};
  color: ${p => p.theme.color.onBrand};
  font-size: 13px;
  font-weight: ${p => p.theme.fontWeight.bold};
  padding: 2px 10px;
  border-radius: ${p => p.theme.radius.pill};
`;
