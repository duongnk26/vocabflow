import type { WritingErrorHuntItem } from '../domain/writingErrorHunt';

let errorHuntPromise: Promise<WritingErrorHuntItem[]> | null = null;

export function loadWritingErrorHunt(): Promise<WritingErrorHuntItem[]> {
  if (!errorHuntPromise) {
    errorHuntPromise = import('./writingErrorHunt.json').then(
      (mod) => mod.default as WritingErrorHuntItem[]
    );
  }
  return errorHuntPromise;
}
