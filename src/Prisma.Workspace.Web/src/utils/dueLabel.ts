/** Prazo curto em pt-BR (ex.: "05 de dez."). */
export function dueLabel(date?: string | null) {
  if (!date) return 'Sem prazo';
  return new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}
