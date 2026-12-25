import { describe, expect, it } from 'vitest';
import { formatOAuthErrorMessage, parseOAuthRedirect } from '../src/domain/oauth';

describe('parseOAuthRedirect', () => {
  it('returns null fields for clean URL without OAuth params', () => {
    expect(parseOAuthRedirect('https://vocabflow-two.vercel.app/?tab=study#top')).toEqual({
      provider: null,
      errorCode: null,
      cleanUrl: null
    });
  });

  it('detects Google OAuth success and strips oauth param', () => {
    expect(parseOAuthRedirect('https://vocabflow-two.vercel.app/?oauth=google')).toEqual({
      provider: 'google',
      errorCode: null,
      cleanUrl: '/'
    });
  });

  it('extracts error code and preserves unrelated query params and hash', () => {
    expect(
      parseOAuthRedirect(
        'https://vocabflow-two.vercel.app/?oauth_error=1&error=account_not_linked&tab=study#settings'
      )
    ).toEqual({
      provider: null,
      errorCode: 'account_not_linked',
      cleanUrl: '/?tab=study#settings'
    });
  });

  it('falls back to oauth_failed when oauth_error is present without error param', () => {
    expect(parseOAuthRedirect('https://vocabflow-two.vercel.app/?oauth_error=1')).toEqual({
      provider: null,
      errorCode: 'oauth_failed',
      cleanUrl: '/'
    });
  });
});

describe('formatOAuthErrorMessage', () => {
  it('maps known error codes to Vietnamese messages', () => {
    expect(formatOAuthErrorMessage('account_not_linked')).toBe(
      'Email này đã có tài khoản mật khẩu. Hãy đăng nhập bằng email & mật khẩu trước, hoặc chọn tài khoản Google khác.'
    );
    expect(formatOAuthErrorMessage('access_denied')).toBe('Bạn đã hủy đăng nhập bằng Google.');
    expect(formatOAuthErrorMessage('state_mismatch')).toBe(
      'Phiên đăng nhập Google đã hết hạn. Vui lòng thử lại.'
    );
    expect(formatOAuthErrorMessage('invalid_code')).toBe(
      'Phiên đăng nhập Google đã hết hạn. Vui lòng thử lại.'
    );
    expect(formatOAuthErrorMessage('unknown_err')).toBe(
      'Đăng nhập Google chưa hoàn tất. Vui lòng thử lại.'
    );
  });
});
