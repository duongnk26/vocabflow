import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;

if (!url) {
  console.log('[db:migrate] Skipping: DATABASE_URL is not set.');
  process.exit(0);
}

try {
  console.log('[db:migrate] Applying Drizzle migrations to Neon Postgres...');
  const sql = neon(url);
  const db = drizzle(sql);
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('[db:migrate] Migrations applied successfully.');
} catch (err) {
  console.error('[db:migrate] Migration failed:', err);
  process.exit(1);
}
