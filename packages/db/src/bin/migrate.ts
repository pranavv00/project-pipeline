import { createLogger, loadConfig } from "@studio/core";
import { migrate, openDb, seedDemo } from "../index";

// pnpm db:migrate — applies pending migrations and seeds the demo brand.
const log = createLogger();
const config = loadConfig(process.env);
const db = await openDb({ databaseUrl: config.databaseUrl, surface: config.surface });
try {
  const applied = await migrate(db);
  await seedDemo(db, config.surface);
  log.info("database ready", { driver: db.driver, applied });
} finally {
  await db.close();
}
