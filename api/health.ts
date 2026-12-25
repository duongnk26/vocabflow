import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isDatabaseConfigured } from '../server/db/index';

export default function handler(_req: VercelRequest, res: VercelResponse): void {
  const dbConfigured = isDatabaseConfigured();
  const googleAuthEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  res.status(200).json({
    ok: true,
    dbConfigured,
    googleAuthEnabled
  });
}
