import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  hasLexicalEnrichment,
  MAX_PERSONAL_SENTENCE_LEN,
  packLexicalMetadata,
  sanitizeLexicalEnrichment,
  sanitizePersonalSentence,
  unpackLexicalMetadata
} from '../src/domain/lexical';
import {
  formatRecordingDuration,
  mapRecordingError,
  pickSupportedAudioMimeType
} from '../src/domain/shadowing';
import { VocabFlowDB } from '../src/storage/db';
import { composeEffectiveCards, VocabRepository } from '../src/storage/repository';

describe('Personal Sentence lexical metadata', () => {
  it('sanitizes whitespace, empty values, and enforces 300-char limit', () => {
    expect(sanitizePersonalSentence(undefined)).toBeUndefined();
    expect(sanitizePersonalSentence(null)).toBeNull();
    expect(sanitizePersonalSentence('   \n\t  ')).toBeNull();
    expect(sanitizePersonalSentence('  I   want\nto  mitigate   stress. ')).toBe(
      'I want to mitigate stress.'
    );
    const longInput = 'a'.repeat(MAX_PERSONAL_SENTENCE_LEN + 50);
    const sanitized = sanitizePersonalSentence(longInput);
    expect(sanitized?.length).toBe(MAX_PERSONAL_SENTENCE_LEN);
  });

  it('packs and unpacks personalSentence via metadata JSONB without breaking hasLexicalEnrichment', () => {
    const onlySentence = sanitizeLexicalEnrichment({
      personalSentence: 'Trees mitigate heat in my neighborhood.'
    });
    expect(onlySentence).toEqual({
      personalSentence: 'Trees mitigate heat in my neighborhood.'
    });
    expect(hasLexicalEnrichment(onlySentence)).toBe(false);

    const packed = packLexicalMetadata(onlySentence);
    expect(packed).toEqual({
      personalSentence: 'Trees mitigate heat in my neighborhood.'
    });
    expect(unpackLexicalMetadata(packed)).toEqual({
      personalSentence: 'Trees mitigate heat in my neighborhood.'
    });

    const cleared = packLexicalMetadata({ personalSentence: '' });
    expect(cleared).toEqual({ personalSentence: null });
    expect(unpackLexicalMetadata(cleared)).toEqual({ personalSentence: null });

    expect(
      sanitizeLexicalEnrichment({
        metadata: { personalSentence: 'From nested metadata.' }
      })
    ).toEqual({ personalSentence: 'From nested metadata.' });
  });
});

describe('VocabRepository.savePersonalSentence', () => {
  let db: VocabFlowDB;
  let repo: VocabRepository;

  beforeEach(async () => {
    db = new VocabFlowDB(`vocabflow-speaking-test-${Math.random().toString(36).slice(2)}`);
    await db.open();
    repo = new VocabRepository(db, STATIC_CATALOG);
    await repo.init();
  });

  it('creates an override preserving catalog fields, marks dirty for sync, and clears cleanly', async () => {
    const snapshot = await repo.loadHydrated();
    const target = snapshot.cards.find((c) => c.deck === 'ielts4to6' && c.isCatalog);
    expect(target).toBeDefined();

    const originalWord = target!.word;
    const originalMeaning = target!.meaning;
    const originalCollocations = target!.collocations;

    await repo.savePersonalSentence(
      target!,
      `  I practice using "${originalWord}"\n in my daily writing. `
    );

    const customRow = await db.userCustomCards.get(target!.id);
    expect(customRow).toBeDefined();
    expect(customRow!.isOverride).toBe(true);
    expect(customRow!.word).toBe(originalWord);
    expect(customRow!.meaning).toBe(originalMeaning);
    expect(customRow!.collocations).toEqual(originalCollocations);
    expect(customRow!.personalSentence).toBe(
      `I practice using "${originalWord}" in my daily writing.`
    );

    const syncMeta = await db.meta.get('sync');
    expect((syncMeta as { pendingCustomCardIds?: string[] })?.pendingCustomCardIds).toContain(
      target!.id
    );

    const afterSave = await repo.loadHydrated();
    const reloaded = afterSave.cards.find((c) => c.id === target!.id);
    expect(reloaded?.personalSentence).toBe(
      `I practice using "${originalWord}" in my daily writing.`
    );

    // Clearing sets personalSentence to null
    await repo.savePersonalSentence(reloaded!, '   ');
    const clearedRow = await db.userCustomCards.get(target!.id);
    expect(clearedRow?.personalSentence).toBeNull();

    const composed = composeEffectiveCards(
      repo.catalog,
      [],
      await db.userCustomCards.toArray()
    );
    expect(composed.find((c) => c.id === target!.id)?.personalSentence).toBeNull();
    db.close();
  });
});

describe('Shadowing recorder helpers', () => {
  it('picks the first supported audio MIME type in priority order', () => {
    expect(pickSupportedAudioMimeType((m) => m === 'audio/mp4')).toBe('audio/mp4');
    expect(
      pickSupportedAudioMimeType((m) => m === 'audio/webm' || m === 'audio/webm;codecs=opus')
    ).toBe('audio/webm;codecs=opus');
    expect(pickSupportedAudioMimeType(() => false)).toBeUndefined();
  });

  it('formats recording durations cleanly as m:ss', () => {
    expect(formatRecordingDuration(0)).toBe('0:00');
    expect(formatRecordingDuration(3400)).toBe('0:03');
    expect(formatRecordingDuration(12_000)).toBe('0:12');
    expect(formatRecordingDuration(65_900)).toBe('1:05');
    expect(formatRecordingDuration(-500)).toBe('0:00');
  });

  it('maps MediaRecorder/getUserMedia errors to friendly Vietnamese messages', () => {
    expect(mapRecordingError({ name: 'NotAllowedError' })).toContain('quyền micro');
    expect(mapRecordingError({ name: 'PermissionDeniedError' })).toContain('quyền micro');
    expect(mapRecordingError({ name: 'NotFoundError' })).toContain('Không tìm thấy micro');
    expect(mapRecordingError({ name: 'NotReadableError' })).toContain('ứng dụng khác');
    expect(mapRecordingError(new Error('unknown'))).toContain('Không thể ghi âm');
  });
});
