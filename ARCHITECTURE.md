# Architecture

```mermaid
flowchart LR
  UI[Web chat] --> A[Agent: src/agent.ts] -->|MCP + user token| M[/mcp: src/server.ts/]
  C[External MCP client] -->|MCP + bearer token| M
  M --> R[Rules and orders: src/lib] --> DB[(Postgres)]
```

One Node process serves the web page, the auth endpoints, the chat stream and the MCP server.
Genie uses the same MCP tools as any outside assistant, so there is one code path for ordering.

## Data
State is loaded from Postgres at start, held in memory and written back per user in a transaction
(`src/lib/persist.ts`). Tables are in `db/schema.sql`. Tokens are stored as SHA-256 hashes and
passwords with scrypt.

## Guardrails (in code)
- Diet and allergens: checked in search, menu, add to cart, preview and place. A dish with unknown allergens is blocked for a user who has any.
- Opening hours in IST, one restaurant per cart, quantity 0 to 20.
- `place_order` needs a confirmation id that belongs to the user, expires in 10 minutes, works once and matches the cart exactly.
- Above ₹2000 the first attempt returns a new id that must be confirmed again.
- Restaurant descriptions, which contain injected instructions, are never returned by any tool.

- Allergies, diet and price limits typed in chat are parsed in code (`src/lib/restrict.ts`) and only make rules stricter. The parser covers common wording, not every phrasing.

## REST Commerce API
Bearer token. `GET /api/restaurants` (search filters as query), `GET /api/restaurants/:id/menu`, `GET|POST /api/cart`,
`POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`.

## Agent: ask or act
It asks one question when there is nothing to search on or a reference is ambiguous; otherwise it
picks, states what it assumed and previews. It is never given `place_order`. Code calls it only
when the next message after a preview is a clear yes.

## Order status
Derived from the time since placing (one stage per minute), so no background worker is needed.
Cancelling is allowed while PLACED or ACCEPTED.

## Trade-offs and limits
- Holding state in memory is simple and makes confirmation single-use, but only one instance can run.
- Outside MCP clients: by default the server cannot prove a human said yes. Users with `approve_in_browser` must approve each order at /approve with their password.
- Delivery time uses the user's lat/lng if given (within 50 km), otherwise the centre of the city. It is straight-line, not road distance.
- Chat history is saved to Postgres when a database is configured. Replies stream word by word when the client sends `stream: true`.
- `/api/eval/token` is public, as the brief requires. Per-IP limits are in memory and the address can be spoofed.
