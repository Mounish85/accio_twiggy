import type { Query } from "./persist.ts";

export type Session = { history: any[]; pending?: string; busy?: boolean };
export type SessionStore = { load(user: string): Promise<Session>; save(user: string, s: Session): Promise<void> };

export function dbSessions(q: Query): SessionStore {
  return {
    async load(user) {
      const row = (await q("select history, pending from chat_sessions where user_id=$1", [user])).rows[0];
      return { history: row?.history ?? [], pending: row?.pending ?? undefined };
    },
    async save(user, s) {
      await q(`insert into chat_sessions values ($1,$2,$3) on conflict (user_id) do update set history=$2, pending=$3`,
        [user, JSON.stringify(s.history), s.pending ?? null]);
    },
  };
}
