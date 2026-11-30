const tails = new Map<string, Promise<unknown>>();

/**
 * Trava, autosave e título gravam a mesma linha da página (RowVersion). Em paralelo, uma das
 * chamadas recebe 409; por isso as gravações de uma página saem uma por vez, na ordem pedida.
 */
export function enqueueWikiWrite<T>(pageId: string, write: () => Promise<T>): Promise<T> {
  const next = (tails.get(pageId) ?? Promise.resolve()).then(write, write);
  tails.set(pageId, next);
  const clear = () => { if (tails.get(pageId) === next) tails.delete(pageId); };
  next.then(clear, clear);
  return next;
}
