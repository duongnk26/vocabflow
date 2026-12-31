import type { SpeechAccent } from './staticAudioManifest';

export type SpeakerGender = 'female' | 'male';

export interface ListeningVoiceProfile {
  voice: string;
  accent: SpeechAccent;
  accentLabel: string;
  flag: string;
  gender: SpeakerGender;
}

export interface ListeningVoiceTurnInput {
  speaker: 'A' | 'B';
  speakerLabel?: string;
  text?: string;
}

export interface ListeningVoiceItemInput {
  id: string;
  part: 'part3' | 'part4';
  turns: readonly ListeningVoiceTurnInput[];
}

export interface ResolveListeningTurnVoiceOptions {
  speakerLabel?: string;
  itemText?: string;
}

export const PART3_PAIRS: readonly [ListeningVoiceProfile, ListeningVoiceProfile][];
export const PART4_LECTURERS: readonly ListeningVoiceProfile[];
export const COMMONWEALTH_LEXICON_RE: RegExp;

export function hashItemId(itemId: string): number;
export function inferSpeakerGender(speakerLabel?: string): SpeakerGender | null;
export function buildListeningTurnAudioKey(itemId: string, turnIndex: number): string;
export function buildListeningAudioFilename(itemId: string, turnIndex: number): string;
export function resolveListeningTurnVoiceProfile(
  itemId: string,
  speaker: 'A' | 'B',
  part: 'part3' | 'part4',
  options?: ResolveListeningTurnVoiceOptions
): ListeningVoiceProfile;
export function resolveListeningItemVoiceProfiles(
  item: ListeningVoiceItemInput
): ListeningVoiceProfile[];
export function escapeXml(input: string): string;
export function buildGoogleSsml(text: string, pivotPhrase?: string): string;
