/** Horas no formato brasileiro: 1105.58 vira "1.105,58 h". */
export const formatHours = (value: number) =>
  `${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`;
