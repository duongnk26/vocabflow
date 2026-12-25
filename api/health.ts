import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isDatabaseConfigured } from '../server/db/index.js';

export default function handler(_req: VercelRequest, res: VercelResponse): void {
  const dbConfigured = isDatabaseConfigured();
  const googleAuthEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
  res.status(200).json({
    ok: true,
    dbConfigured,
    googleAuthEnabled
  });
}
