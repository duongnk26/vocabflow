import type { ReadingPassageItem } from '../domain/readingPassage';
import type { ReadingSentenceItem } from '../domain/readingSentence';

let passagesPromise: Promise<ReadingPassageItem[]> | null = null;
let sentencesPromise: Promise<ReadingSentenceItem[]> | null = null;

export function loadReadingPassages(): Promise<ReadingPassageItem[]> {
  if (!passagesPromise) {
    passagesPromise = import('./readingPassages.json').then(
      (mod) => mod.default as ReadingPassageItem[]
    );
  }
  return passagesPromise;
}

export function loadReadingSentences(): Promise<ReadingSentenceItem[]> {
  if (!sentencesPromise) {
    sentencesPromise = import('./readingSentences.json').then(
      (mod) => mod.default as ReadingSentenceItem[]
    );
  }
  return sentencesPromise;
}
