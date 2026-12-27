import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { allow } from "../src/lib/limit.ts";
import { dbSessions } from "../src/lib/history.ts";

test("rate limit blocks above the maximum and resets", () => {
  assert.ok(allow("ip", 2, 1000, 0) && allow("ip", 2, 1000, 1));
  assert.equal(allow("ip", 2, 1000, 2), false);
  assert.ok(allow("ip", 2, 1000, 1000));
});

test("chat history and the pending confirmation survive a restart", async () => {
  const db = new PGlite();
  await db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  const user = crypto.randomUUID();
  await db.query("insert into users (id,diet,city) values ($1,'veg','Pune')", [user]);
  const q = (s: string, p?: unknown[]) => db.query(s, p) as any;
  await dbSessions(q).save(user, { history: [{ role: "user", content: "hi" }], pending: "abc" });
  assert.deepEqual(await dbSessions(q).load(user), { history: [{ role: "user", content: "hi" }], pending: "abc" });
});
