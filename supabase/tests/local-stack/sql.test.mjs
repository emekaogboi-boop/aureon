import { test } from "node:test";
import { createDatabase, readSupabaseFile } from "./database.mjs";

// Each file is the same script an administrator runs with psql against a disposable project.
for (const name of ["profile_security.sql", "risk_config.sql", "backtest_queue.sql", "backtest_fib.sql", "backtest_original_fib.sql", "backtest_mnq_proxy.sql", "backtest_structure_research.sql", "backtest_phase12.sql", "backtest_phase13.sql"]) {
  test("supabase/tests/" + name, async () => {
    const db = await createDatabase();
    try { await db.exec(await readSupabaseFile("tests/" + name)); }
    finally { await db.close(); }
  });
}
