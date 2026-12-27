import type { Diet, Profile } from "./rules.ts";

export type Extra = { allergens: string[]; diet?: Diet; maxTotal?: number };
const WORDS: Record<string, string> = { peanut: "peanuts?|moongphali|groundnuts?", tree_nut: "tree[ _-]?nuts?|cashews?|kaju|almonds?|badam|walnuts?",
  dairy: "dairy|milk|lactose", gluten: "gluten|wheat", soy: "soya?", sesame: "sesame|til", egg: "eggs?|anda",
  shellfish: "shellfish|prawns?|shrimp", fish: "fish", mustard: "mustard" };
const RANK: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

/** Restrictions stated in a chat message. They only ever make the profile stricter. */
export function parseRestrictions(message: string, previous: Extra = { allergens: [] }): Extra {
  const text = message.toLowerCase(), allergy = /allerg|intoleran/.test(text);
  const found = Object.entries(WORDS).filter(([, w]) => (allergy && new RegExp(`\\b(${w})\\b`).test(text))
    || new RegExp(`\\b(no|without|avoid|bina)\\s+(any\\s+)?(${w})\\b|\\b(${w})[ -](free|nahi|mat)\\b`).test(text)).map(([k]) => k);
  if (/\b(no|without|avoid|bina)\s+nuts?\b|\bnut[ -](free|allergy)\b|allergic to nuts/.test(text)) found.push("peanut", "tree_nut");
  let diet = previous.diet;
  const said: Diet | undefined = /\bjain\b/.test(text) ? "jain" : /\b(i am|i'm|im|we are)\s+(a\s+)?(veg|vegetarian)\b|\bpure veg\b|\bvegetarian\b/.test(text) ? "veg" : undefined;
  if (said && RANK[said] > RANK[diet ?? "nonveg"]) diet = said;
  const price = text.match(/(?:under|below|within|less than|upto|up to|max)\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})\b(?!\s*(?:min|km))|(\d{2,6})\s*ke andar/);
  return { allergens: [...new Set([...previous.allergens, ...found])], diet, maxTotal: price ? Number(price[1] ?? price[2]) : previous.maxTotal };
}

export function effective(p: Profile, extra?: Extra): Profile {
  if (!extra) return p;
  return { ...p, allergens: [...p.allergens, ...extra.allergens],
    diet: extra.diet && RANK[extra.diet] > RANK[p.diet] ? extra.diet : p.diet };
}
