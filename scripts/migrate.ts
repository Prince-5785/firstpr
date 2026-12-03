import { createPgDb } from "../src/lib/db/pg";
import { migrate } from "../src/lib/db/migrate";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const db = createPgDb(url, process.env.DATABASE_CA_CERT || undefined);
const applied = await migrate(db);
console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date");
await db.close();
