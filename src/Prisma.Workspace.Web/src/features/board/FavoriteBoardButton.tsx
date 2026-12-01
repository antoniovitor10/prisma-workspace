import { Star } from 'lucide-react';
import styled from 'styled-components';
import { setFavoriteBoard, useBoardPreferences } from './boardPreferences';

const StarButton = styled.button`
  display: grid;
  width: 40px;
  height: 40px;
  flex: 0 0 40px;
  place-items: center;
  border: 1px solid ${({ theme }) => theme.color.border};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.color.surface};
  color: ${({ theme }) => theme.color.textMutedAccessible};

  &[aria-pressed='true'] { color: ${({ theme }) => theme.color.brandAccessible}; border-color: ${({ theme }) => theme.color.brandAccessible}; }
  &[aria-pressed='true'] svg { fill: currentColor; }
  &:hover { border-color: ${({ theme }) => theme.color.brand}; }
`;

/** Estrela que marca ou desmarca o quadro favorito exibido no Início. */
export function FavoriteBoardButton({ boardId }: { boardId: string }) {
  const { favoriteBoardId } = useBoardPreferences();
  const favorite = favoriteBoardId === boardId;
  return (
    <StarButton
      type="button"
      aria-label="Quadro favorito"
      aria-pressed={favorite}
      title={favorite ? 'Desmarcar quadro favorito' : 'Marcar como quadro favorito'}
      onClick={() => setFavoriteBoard(favorite ? null : boardId)}
    >
      <Star size={17} aria-hidden="true" />
    </StarButton>
  );
}
