export interface OAuthRedirectState {
  provider: 'google' | null;
  errorCode: string | null;
  cleanUrl: string | null;
}

export function parseOAuthRedirect(href: string): OAuthRedirectState {
  const url = new URL(href);
  const oauthParam = url.searchParams.get('oauth');
  const oauthErrorParam = url.searchParams.get('oauth_error');
  const errorParam = url.searchParams.get('error');

  const hasAnyParam =
    url.searchParams.has('oauth') ||
    url.searchParams.has('oauth_error') ||
    url.searchParams.has('error');

  const provider: 'google' | null = oauthParam === 'google' ? 'google' : null;
  const errorCode: string | null = errorParam
    ? errorParam
    : oauthErrorParam
      ? 'oauth_failed'
      : null;

  let cleanUrl: string | null = null;
  if (hasAnyParam) {
    url.searchParams.delete('oauth');
    url.searchParams.delete('oauth_error');
    url.searchParams.delete('error');
    cleanUrl = url.pathname + (url.search ? url.search : '') + url.hash;
  }

  return { provider, errorCode, cleanUrl };
}

export function formatOAuthErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case 'account_not_linked':
      return 'Email này đã có tài khoản mật khẩu. Hãy đăng nhập bằng email & mật khẩu trước, hoặc chọn tài khoản Google khác.';
    case 'access_denied':
      return 'Bạn đã hủy đăng nhập bằng Google.';
    case 'state_mismatch':
    case 'invalid_code':
      return 'Phiên đăng nhập Google đã hết hạn. Vui lòng thử lại.';
    default:
      return 'Đăng nhập Google chưa hoàn tất. Vui lòng thử lại.';
  }
}
