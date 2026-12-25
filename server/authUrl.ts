export function restoreAuthRequestUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  const authPath = url.searchParams.get('__auth_path');
  if (authPath !== null) {
    url.searchParams.delete('__auth_path');
    if (url.pathname === '/api/auth' || url.pathname === '/api/auth/') {
      const normalized = authPath.replace(/^\/+/, '');
      url.pathname = normalized ? `/api/auth/${normalized}` : '/api/auth';
    }
  }
  return url.toString();
}
