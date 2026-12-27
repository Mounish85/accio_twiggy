import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

type Query = (sql: string, params?: unknown[]) => Promise<unknown>;
const file = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

/** Safe to run twice: existing rows are left as they are. */
export async function seed(query: Query, exec: (sql: string) => Promise<unknown>) {
  await exec(file("./schema.sql"));
  const restaurants = JSON.parse(file("../data/restaurants.json")).map((r: any) => {
    const [opens, closes] = r.open_hours.split("-");
    return { ...r, opens, closes };
  });
  // One statement per table, so there is no long chain of round trips to drop.
  await query(`insert into restaurants
    select * from jsonb_to_recordset($1::jsonb) as r(id text, name text, city text, cuisine text, description text,
      lat double precision, lng double precision, rating real, opens text, closes text, is_open boolean, price_band int)
    on conflict do nothing`, [JSON.stringify(restaurants)]);
  await query(`insert into dishes
    select * from jsonb_to_recordset($1::jsonb) as d(id text, restaurant_id text, name text, veg_type text,
      jain_friendly boolean, spice_level int, allergens text[], price int, prep_minutes int, rating real)
    on conflict do nothing`, [file("../data/dishes.json")]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { default: pg } = await import("pg");
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await seed((q, p) => db.query(q, p as any[]), q => db.query(q));
  await db.end();
  console.log("Seeded");
}
