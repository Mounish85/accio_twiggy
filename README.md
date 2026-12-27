# Twiggy Genie (work in progress)
Node 22.6+. `npm install`, `npm test`, `npm start` (port 3000).

Get a test token:
`curl -X POST localhost:3000/api/eval/token -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru"}'`

Then connect an MCP client to `http://localhost:3000/mcp` with `Authorization: Bearer <token>`.
`node --experimental-strip-types smoke.ts` runs an end-to-end check (start with `PORT=3111`).

Database: put DATABASE_URL in .env.local, run `npm run seed`, then `node --experimental-strip-types --env-file=.env.local src/server.ts`. Without it, data stays in memory. Run a single instance.

Sign up: POST /api/signup `{email,password,profile}`. Log in: POST /api/login.

Web chat: open http://localhost:3000. Set LLM_API_KEY (Gemini by default; LLM_BASE_URL and LLM_MODEL to change).
`chat-smoke.ts` tests the chat with a scripted model (server: PORT=3111 LLM_BASE_URL=http://127.0.0.1:3222).

Evals: with the server running, `npm run eval` (results in evals/results.md).

Design notes: ARCHITECTURE.md. Restaurants follow their opening hours (IST), so late at night searches can be empty.


## Eval results (40 sample intents)
| Metric | Result |
| --- | --- |
| Task success | 34/40 |
| Constraint violations | 0 |
| Errored runs | 0 |
| Average tool calls | 2.8 |
| Latency median / p95 | 8.5s / 19.0s |
| Tokens in / out | 180598 / 3780 |

Run with opening hours fixed at 12:00 IST (`EVAL_TIME_IST`). Scoring is
automated and lenient for refusal and follow-up intents, which are sent
as single messages.