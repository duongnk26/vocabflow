import { describe, expect, it } from 'vitest';
import { restoreAuthRequestUrl } from '../server/authUrl';

describe('restoreAuthRequestUrl', () => {
  it('restores rewritten multi-segment POST path', () => {
    expect(
      restoreAuthRequestUrl('https://vocabflow-two.vercel.app/api/auth?__auth_path=sign-in%2Fsocial')
    ).toBe('https://vocabflow-two.vercel.app/api/auth/sign-in/social');
  });

  it('restores OAuth callback path and preserves Google query params', () => {
    expect(
      restoreAuthRequestUrl(
        'https://vocabflow-two.vercel.app/api/auth?code=abc&state=xyz&__auth_path=callback%2Fgoogle'
      )
    ).toBe('https://vocabflow-two.vercel.app/api/auth/callback/google?code=abc&state=xyz');
  });

  it('strips __auth_path without duplicating segments when pathname is already preserved', () => {
    expect(
      restoreAuthRequestUrl(
        'https://vocabflow-two.vercel.app/api/auth/callback/google?code=abc&__auth_path=callback%2Fgoogle'
      )
    ).toBe('https://vocabflow-two.vercel.app/api/auth/callback/google?code=abc');
  });

  it('returns direct request without __auth_path unchanged', () => {
    expect(
      restoreAuthRequestUrl('https://vocabflow-two.vercel.app/api/auth/get-session?foo=bar')
    ).toBe('https://vocabflow-two.vercel.app/api/auth/get-session?foo=bar');
  });

  it('normalizes trailing slash on /api/auth/ and leading slashes in __auth_path', () => {
    expect(
      restoreAuthRequestUrl(
        'https://vocabflow-two.vercel.app/api/auth/?__auth_path=%2F%2Fsign-in%2Femail'
      )
    ).toBe('https://vocabflow-two.vercel.app/api/auth/sign-in/email');
  });
});
