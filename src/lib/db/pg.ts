import pg from "pg";
import type { Db } from "./types";

// Return timestamptz as Date and int8/numeric as JS numbers (all our counts fit in 2^53).
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

/**
 * Remote connections use TLS. With `caCert` (the provider's CA, e.g. Supabase's) the server is verified.
 * shortcut: without it the link is encrypted but the server unverified; set DATABASE_CA_CERT in production.
 */
export function createPgDb(connectionString: string, caCert?: string): Db {
  const local = /sslmode=disable|localhost|127\.0\.0\.1/.test(connectionString);
  const pool = new pg.Pool({
    connectionString,
    max: 5,
    ssl: local ? undefined : caCert ? { ca: caCert } : { rejectUnauthorized: false },
  });
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(sql, params);
      return res.rows as T[];
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    close: () => pool.end(),
  };
}
