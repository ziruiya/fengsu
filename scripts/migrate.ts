import { getPool, closePool } from "@/server/db";
import { migrate } from "@/server/migrate";

async function main() {
  const applied = await migrate(getPool());
  console.log(applied.length ? `applied: ${applied.join(", ")}` : "database is up to date");
  await closePool();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
