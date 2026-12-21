import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Cadenca } from "../app.js";

/**
 * Hosted mode: every wallet gets its own account and its own private workspace.
 *
 * - accounts.db (next to the main workspace) maps wallet → workspace id, keeps browser sessions
 *   and an index of agent tokens (token hash → workspace) so /mcp finds the right workspace.
 * - each workspace is a normal Cadenca database in workspaces/<id>/cadenca.db, opened on demand
 *   and closed again when idle, so memory stays flat however many people sign up.
 * - the server's own workspace (the one the admin password opens) is id "main".
 */

export const MAIN = "main";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export interface Account {
  address: string;
  ws: string;
  created_at: string;
  last_seen_at: string;
}

export class Tenants {
  private db: DatabaseSync;
  private open = new Map<string, { app: Cadenca; used: number }>();
  private ids = new WeakMap<Cadenca, string>();
  private timer: NodeJS.Timeout;

  constructor(
    private home: string,
    private main: Cadenca,
    private opts: { maxOpen?: number; idleMs?: number; clock?: () => Date } = {},
  ) {
    mkdirSync(join(home, "workspaces"), { recursive: true });
    this.db = new DatabaseSync(join(home, "accounts.db"));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (address TEXT PRIMARY KEY, ws TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, ws TEXT NOT NULL, address TEXT, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS token_index (hash TEXT PRIMARY KEY, ws TEXT NOT NULL);
    `);
    this.ids.set(main, MAIN);
    this.timer = setInterval(() => this.closeIdle(), 60_000);
    this.timer.unref();
  }

  private now() {
    return (this.opts.clock?.() ?? new Date()).toISOString();
  }

  /** The workspace for an id, opening it if needed. */
  get(ws: string): Cadenca {
    if (ws === MAIN) return this.main;
    if (!/^w_[a-z0-9]{12,}$/.test(ws)) throw new Error("bad workspace id");
    const hit = this.open.get(ws);
    if (hit) {
      hit.used = Date.now();
      return hit.app;
    }
    const app = new Cadenca({ home: join(this.home, "workspaces", ws) });
    this.ids.set(app, ws);
    this.open.set(ws, { app, used: Date.now() });
    this.evict();
    return app;
  }

  idOf(app: Cadenca): string {
    return this.ids.get(app) ?? MAIN;
  }

  /** The account for a wallet, created (with a fresh workspace and sample data) the first time it signs in. */
  accountFor(address: string): { account: Account; created: boolean } {
    const a = address.toLowerCase();
    const found = this.db.prepare("SELECT * FROM accounts WHERE address = ?").get(a) as unknown as Account | undefined;
    const now = this.now();
    if (found) {
      this.db.prepare("UPDATE accounts SET last_seen_at = ? WHERE address = ?").run(now, a);
      return { account: { ...found, last_seen_at: now }, created: false };
    }
    const ws = "w_" + randomBytes(9).toString("hex");
    const app = new Cadenca({ home: join(this.home, "workspaces", ws), demo: true });
    const owner = app.engine.owner();
    app.engine.db.update("members", owner.id, { name: shortAddress(a), title: "Owner · " + shortAddress(a) });
    this.ids.set(app, ws);
    this.open.set(ws, { app, used: Date.now() });
    this.evict();
    this.db.prepare("INSERT INTO accounts (address, ws, created_at, last_seen_at) VALUES (?, ?, ?, ?)").run(a, ws, now, now);
    return { account: { address: a, ws, created_at: now, last_seen_at: now }, created: true };
  }

  count(): number {
    return (this.db.prepare("SELECT count(*) n FROM accounts").get() as { n: number }).n;
  }

  // ── browser sessions ──
  createSession(ws: string, address: string | null): string {
    const s = randomBytes(32).toString("base64url");
    const exp = new Date(Date.now() + 30 * 86400_000).toISOString();
    this.db.prepare("INSERT INTO sessions (hash, ws, address, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(sha(s), ws, address, this.now(), exp);
    return s;
  }

  session(s: string | undefined): { ws: string; address: string | null } | null {
    if (!s) return null;
    const r = this.db.prepare("SELECT ws, address, expires_at FROM sessions WHERE hash = ?").get(sha(s)) as { ws: string; address: string | null; expires_at: string } | undefined;
    if (!r || r.expires_at < new Date().toISOString()) return null;
    return { ws: r.ws, address: r.address };
  }

  endSession(s: string | undefined) {
    if (s) this.db.prepare("DELETE FROM sessions WHERE hash = ?").run(sha(s));
  }

  // ── agent tokens: which workspace a bearer token belongs to ──
  indexToken(token: string, ws: string) {
    this.db.prepare("INSERT OR REPLACE INTO token_index (hash, ws) VALUES (?, ?)").run(sha(token), ws);
  }

  /** The workspace that issued a token; tokens made before hosted mode (or by the CLI) belong to main. */
  wsForToken(token: string): string {
    const r = this.db.prepare("SELECT ws FROM token_index WHERE hash = ?").get(sha(token)) as { ws: string } | undefined;
    return r?.ws ?? MAIN;
  }

  private evict() {
    const max = this.opts.maxOpen ?? 40;
    if (this.open.size <= max) return;
    const oldest = [...this.open.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, this.open.size - max);
    for (const [ws, o] of oldest) this.release(ws, o.app);
  }

  private closeIdle() {
    const idle = this.opts.idleMs ?? 15 * 60_000;
    for (const [ws, o] of this.open) if (Date.now() - o.used > idle && o.app.engine.events.listenerCount("event") === 0) this.release(ws, o.app);
  }

  private release(ws: string, app: Cadenca) {
    // a workspace with a live event stream or a running assistant turn stays open
    if (app.engine.events.listenerCount("event") > 0 || app.assistant.busy) return;
    this.open.delete(ws);
    try {
      app.close();
    } catch {
      /* already closed */
    }
  }

  close() {
    clearInterval(this.timer);
    for (const [ws, o] of this.open) {
      this.open.delete(ws);
      try {
        o.app.close();
      } catch {
        /* ignore */
      }
    }
    this.db.close();
  }
}

export function shortAddress(a: string): string {
  return a.slice(0, 6) + "…" + a.slice(-4);
}
