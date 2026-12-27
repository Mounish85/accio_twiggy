import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { seed } from "../db/seed.ts";

test("seeds 120 restaurants and 3000 dishes, safely twice", async () => {
  const db = new PGlite();
  const run = () => seed((q, p) => db.query(q, p), q => db.exec(q));
  await run(); await run();
  const r = await db.query<{ r: number; d: number }>(
    "select (select count(*) from restaurants)::int r, (select count(*) from dishes)::int d");
  assert.deepEqual(r.rows[0], { r: 120, d: 3000 });
});
