import type { ReactNode } from 'react';

/** Desabilita os campos e botões de dentro quando a pessoa não pode editar; a API confere de novo. */
export function EditGate({ allowed, children }: { allowed: boolean; children: ReactNode }) {
  return <fieldset disabled={!allowed} style={{ display: 'contents' }}>{children}</fieldset>;
}
