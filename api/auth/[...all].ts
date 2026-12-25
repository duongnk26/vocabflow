import type { VercelRequest, VercelResponse } from '@vercel/node';
import { toNodeHandler } from 'better-auth/node';
import { getAuth } from '../../server/auth.js';
import { isDatabaseConfigured } from '../../server/db/index.js';

export const config = {
  api: {
    bodyParser: false
  }
};

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'DATABASE_URL is not configured.' });
    return;
  }

  const nodeHandler = toNodeHandler(getAuth());
  await nodeHandler(req, res);
}
