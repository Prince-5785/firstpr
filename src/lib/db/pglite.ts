import { PGlite, types } from "@electric-sql/pglite";
import type { Db } from "./types";

/** In-process Postgres (WASM). `dataDir` undefined = in-memory. Used by tests and the MCP server. */
export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const client = new PGlite(dataDir, {
    parsers: { [types.INT8]: (v: string) => Number(v), [types.NUMERIC]: (v: string) => Number(v) },
  });
  await client.waitReady;
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await client.query<T>(sql, params);
      return res.rows;
    },
    async exec(sql: string) {
      await client.exec(sql);
    },
    close: () => client.close(),
  };
}
