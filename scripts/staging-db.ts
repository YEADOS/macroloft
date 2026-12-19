// Copy the live database into this tree's ./data for MacroLoft β (staging).
// `VACUUM INTO` reads through the WAL, so it's safe against the db the real
// container is serving. Refuses to run from the tree that owns the live db.
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const SRC = resolve(process.env.PROD_DB ?? `${process.env.HOME}/macroloft/data/macroloft.db`);
const OUT = resolve("./data/macroloft.db");
if (SRC === OUT) {
  console.error("This is the live tree — run staging:db from the staging worktree (~/macroloft-staging).");
  process.exit(1);
}
mkdirSync("./data", { recursive: true });
const tmp = `${OUT}.copying`;
rmSync(tmp, { force: true });
const db = new Database(SRC, { readonly: true });
db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
db.close();
for (const f of [OUT, `${OUT}-wal`, `${OUT}-shm`]) if (existsSync(f)) rmSync(f);
renameSync(tmp, OUT);
console.log(`staging db ← ${SRC}`);
