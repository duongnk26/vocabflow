import { getAuth } from '../server/auth.js';
import { restoreAuthRequestUrl } from '../server/authUrl.js';
import { isDatabaseConfigured } from '../server/db/index.js';

async function handleAuth(request: Request): Promise<Response> {
  if (!isDatabaseConfigured()) {
    return Response.json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
  }

  try {
    const restoredUrl = restoreAuthRequestUrl(request.url);
    let authRequest = request;

    if (restoredUrl !== request.url) {
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      authRequest = new Request(restoredUrl, {
        method: request.method,
        headers: request.headers,
        body: hasBody ? await request.arrayBuffer() : undefined
      });
    }

    return await getAuth().handler(authRequest);
  } catch (error) {
    console.error('[api/auth] Unhandled auth error:', error);
    return Response.json({ error: 'Authentication service error' }, { status: 500 });
  }
}

export const GET = handleAuth;
export const POST = handleAuth;
export const PUT = handleAuth;
export const PATCH = handleAuth;
export const DELETE = handleAuth;
export const OPTIONS = handleAuth;
