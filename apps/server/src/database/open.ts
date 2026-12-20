import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function openDatabase(directory: string) {
  mkdirSync(directory, { recursive: true });
  const client = new Database(join(directory, "annota.sqlite"));
  try {
    client.pragma("foreign_keys = ON");
    client.pragma("journal_mode = WAL");
    client.pragma("synchronous = FULL");
    const db = drizzle(client);
    migrate(db, {
      migrationsFolder: fileURLToPath(
        new URL("../../migrations/", import.meta.url),
      ),
    });
    return db;
  } catch (error) {
    client.close();
    throw error;
  }
}
export type Db = ReturnType<typeof openDatabase>;
