import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Cadenca } from "../src/app.js";
import type { Actor } from "../src/engine/engine.js";
import { parseQuery } from "../src/engine/query.js";
import { parseQuickAdd } from "../src/engine/quickadd.js";
import { parseDate } from "../src/engine/util.js";
import { checkComponents } from "../src/engine/workspace.js";
import { verify } from "../src/verify.js";

// Wednesday 2026-12-16, 15:00 UTC
const NOW = new Date("2026-12-16T15:00:00Z");
const TODAY = new Date("2026-12-16T00:00:00Z");

describe("dates", () => {
  it("reads friendly expressions", () => {
    expect(parseDate("today", TODAY)).toBe("2026-12-16");
    expect(parseDate("tomorrow", TODAY)).toBe("2026-12-17");
    expect(parseDate("fri", TODAY)).toBe("2026-12-18");
    expect(parseDate("friday", TODAY)).toBe("2026-12-18");
    expect(parseDate("wed", TODAY)).toBe("2026-12-23");
    expect(parseDate("next fri", TODAY)).toBe("2026-12-25");
    expect(parseDate("+3d", TODAY)).toBe("2026-12-19");
    expect(parseDate("2w", TODAY)).toBe("2026-12-30");
    expect(parseDate("eom", TODAY)).toBe("2026-12-31");
    expect(parseDate("2027-01-05", TODAY)).toBe("2027-01-05");
    expect(parseDate("someday", TODAY)).toBeNull();
  });
});

describe("quick add", () => {
  it("pulls every shortcut out of the line", () => {
    const q = parseQuickAdd("fix login redirect @Maya !high #auth #web due:fri 3pts in:mob sprint:current after:MOB-4", TODAY);
    expect(q).toMatchObject({ title: "Fix login redirect", assignee: "maya", priority: "high", labels: ["auth", "web"], due_date: "2026-12-18", estimate: 3, project: "MOB", sprint: "current", blocked_by: ["MOB-4"] });
  });
  it("supports numeric priority, ~points and 'due next monday'", () => {
    const q = parseQuickAdd('"Write onboarding spec" !2 ~5 +DS due next monday', TODAY);
    expect(q).toMatchObject({ title: "Write onboarding spec", priority: "high", estimate: 5, project: "DS", due_date: "2026-12-28" });
  });
  it("warns instead of failing on junk", () => {
    expect(parseQuickAdd("thing !whenever", TODAY).warnings[0]).toMatch(/priority/);
  });
});

describe("query language", () => {
  it("parses filters, negation, operators, sort and limit", () => {
    const q = parseQuery('status:todo,review -label:wontfix priority:>=high "exact words" sort:due,-priority limit:5');
    expect(q.terms).toEqual([
      { key: "status", op: "=", values: ["todo", "review"], negate: false },
      { key: "label", op: "=", values: ["wontfix"], negate: true },
      { key: "priority", op: ">=", values: ["high"], negate: false },
    ]);
    expect(q.text).toEqual(["exact words"]);
    expect(q.sort).toEqual([{ field: "due", dir: "asc" }, { field: "priority", dir: "desc" }]);
    expect(q.limit).toBe(5);
  });
  it("explains unknown filters", () => {
    expect(() => parseQuery("colour:red")).toThrow(/Unknown filter/);
    expect(() => parseQuery("status:wat")).toThrow(/Unknown status/);
  });
});

describe("canvas check", () => {
  it("flags missing states and accessibility gaps", () => {
    const issues = checkComponents([{ id: "b", type: "button", name: "Go", states: ["default"] }, { id: "i", type: "image", name: "Hero", props: {} }]);
    expect(issues.map((i) => i.rule).sort()).toEqual(["a11y-alt", "a11y-label", "states", "states"]);
  });
});

describe("engine", () => {
  let app: Cadenca;
  let owner: Actor;
  let agent: Actor;
  beforeEach(() => {
    app = new Cadenca({ file: ":memory:", clock: () => NOW, demo: true });
    owner = app.engine.ownerActor("console");
    const t = app.engine.createToken({ name: "Test Agent", scopes: ["read", "write"] });
    agent = app.engine.actorForToken(t.token, "mcp")!;
  });
  afterEach(() => app.close());

  it("seeds a realistic demo workspace", async () => {
    const o = (await app.call("workspace_overview", {}, owner)) as any;
    expect(o.active_projects).toBe(4);
    expect(o.active_sprints).toHaveLength(4);
    expect(o.tasks_completed.last_month).toBeGreaterThan(10);
  });

  it("searches with the query language", async () => {
    const r = (await app.call("task_search", { query: "project:MOB is:blocked" }, agent)) as any;
    expect(r.items.map((t: any) => t.title)).toContain("Billing screen in app");
  });

  it("refuses to finish a task while it is blocked", async () => {
    const blocked = ((await app.call("task_search", { query: '"Billing screen in app"' }, agent)) as any).items[0];
    await expect(app.call("task_move", { id: blocked.id, status: "done" }, agent)).rejects.toThrow(/blocked by/);
  });

  it("refuses dependency cycles", async () => {
    const a = (await app.call("task_create", { project: "DS", title: "A" }, agent)) as any;
    const b = (await app.call("task_create", { project: "DS", title: "B", blocked_by: [a.id] }, agent)) as any;
    await expect(app.call("task_link", { id: a.id, blocked_by: b.id }, agent)).rejects.toThrow(/cycle/);
  });

  it("undo restores exactly what was there", async () => {
    const t = (await app.call("task_create", { project: "WEB", title: "Hero copy", priority: "low" }, agent)) as any;
    await app.call("task_update", { id: t.id, priority: "urgent", labels: ["x"] }, agent);
    await app.call("undo", {}, agent);
    const back = (await app.call("task_get", { id: t.id }, agent)) as any;
    expect(back.priority).toBe("low");
    expect(back.labels).toEqual([]);
  });

  it("undo refuses when someone changed the same task later", async () => {
    const t = (await app.call("task_create", { project: "WEB", title: "Pricing FAQ" }, agent)) as any;
    await app.call("task_update", { id: t.id, priority: "high" }, owner);
    await expect(app.call("undo", {}, agent)).rejects.toThrow(/changed the same items/);
  });

  it("gates destructive actions for agents, not for people", async () => {
    const t = (await app.call("task_create", { project: "API", title: "Temp" }, agent)) as any;
    const pending = (await app.call("task_delete", { id: t.id }, agent)) as any;
    expect(pending.pending_approval).toMatch(/^apr_/);
    const rejected = await app.engine.decideApproval(owner, pending.pending_approval, false, "keep it");
    expect(rejected.status).toBe("rejected");
    expect(await app.call("task_get", { id: t.id }, agent)).toBeTruthy();
    const direct = (await app.call("task_delete", { id: t.id }, owner)) as any;
    expect(direct.deleted).toBe(t.id);
  });

  it("agents cannot approve their own requests", async () => {
    const a = app.engine.requestApproval(agent, "ask", {}, "Send the invoice?");
    await expect(app.engine.decideApproval(agent, a.id, true)).rejects.toThrow(/Only a person/);
  });

  it("a held project refuses agent writes but allows reads and human writes", async () => {
    app.ws.lockProject(owner, "DS", true, "demo prep");
    await expect(app.call("task_create", { project: "DS", title: "Nope" }, agent)).rejects.toThrow(/holding DS/);
    await expect(app.call("board", { project: "DS" }, agent)).resolves.toBeTruthy();
    await expect(app.call("task_create", { project: "DS", title: "Mine" }, owner)).resolves.toBeTruthy();
  });

  it("project-scoped tokens cannot touch other projects", async () => {
    const t = app.engine.createToken({ name: "Scoped", projects: [app.ws.project("MOB")!.id] });
    const scoped = app.engine.actorForToken(t.token, "mcp")!;
    await expect(app.call("task_create", { project: "MOB", title: "ok" }, scoped)).resolves.toBeTruthy();
    await expect(app.call("task_create", { project: "WEB", title: "no" }, scoped)).rejects.toThrow(/limited to other projects/);
  });

  it("read-only tokens cannot write", async () => {
    const t = app.engine.createToken({ name: "Reader", scopes: ["read"] });
    const reader = app.engine.actorForToken(t.token, "mcp")!;
    await expect(app.call("task_create", { project: "MOB", title: "x" }, reader)).rejects.toThrow(/lacks the "write" scope/);
  });

  it("automations react to moves", async () => {
    const t = (await app.call("task_create", { project: "MOB", title: "Polish" }, agent)) as any;
    await app.call("task_move", { id: t.id, status: "review" }, agent);
    expect(((await app.call("task_get", { id: t.id }, agent)) as any).labels).toContain("needs-review");
    await app.call("task_move", { id: t.id, status: "done" }, agent);
    expect(((await app.call("task_get", { id: t.id }, agent)) as any).labels).not.toContain("needs-review");
  });

  it("auto-plans a sprint within capacity and explains skips", async () => {
    const r = (await app.call("sprint_plan", { project: "MOB", auto: true, dry_run: true, capacity: 10 }, agent)) as any;
    expect(r.points).toBeLessThanOrEqual(10);
    expect(r.skipped.some((s: any) => /estimate/.test(s.reason))).toBe(true);
  });

  it("closing a sprint carries unfinished work to the next one", async () => {
    const r = (await app.call("sprint_close", { project: "WEB" }, owner)) as any;
    expect(r.carried_to).toBe("Sprint 13");
    const next = (await app.call("sprint_list", { project: "WEB" }, owner)) as any[];
    expect(next.find((s) => s.name === "Sprint 12").status).toBe("closed");
  });

  it("detects meeting conflicts and suggests free slots", async () => {
    await expect(app.call("meeting_schedule", { title: "Clash", at: "2026-12-16 10:30", attendees: ["@maya"] }, agent)).rejects.toThrow(/Conflicts/);
    const ok = (await app.call("meeting_schedule", { title: "Fine", at: "2026-12-16 16:00", attendees: ["@maya"] }, agent)) as any;
    expect(ok.starts_at).toBe("2026-12-16T16:00:00.000Z");
  });

  it("export → import replace round-trips the workspace", async () => {
    const before = app.ws.exportAll();
    await app.call("task_create", { project: "MOB", title: "Extra" }, owner);
    app.ws.importAll(owner, before, "replace");
    expect(app.ws.exportAll().tasks.length).toBe(before.tasks.length);
  });

  it("every call lands on the audit trail, including refusals", async () => {
    await app.call("task_quick_add", { line: "Audit me in:API" }, agent);
    await app.call("task_move", { id: "API-999", status: "done" }, agent).catch(() => {});
    const feed = (await app.call("activity_feed", { limit: 10 }, owner)) as any[];
    expect(feed.some((f) => f.tool === "task_quick_add" && f.outcome === "ok")).toBe(true);
    expect(feed.some((f) => f.tool === "task_move" && f.outcome === "error")).toBe(true);
  });
});

describe("end to end", () => {
  it("passes `cadenca verify` with a real MCP client", async () => {
    const lines: string[] = [];
    const ok = await verify((l) => lines.push(l));
    expect(lines.join("\n")).not.toMatch(/✗/);
    expect(ok).toBe(true);
  }, 60_000);
});

describe("deployed mode", () => {
  it("accepts the public host, signs in with the password, keeps the key off the browser", async () => {
    process.env.CADENCA_PUBLIC_URL = "https://cadenca.example";
    process.env.CADENCA_ADMIN_PASSWORD = "correct horse battery";
    const saved = { key: process.env.ANTHROPIC_API_KEY, tok: process.env.ANTHROPIC_AUTH_TOKEN };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    const { serve } = await import("../src/http/server.js");
    const app = new Cadenca({ file: ":memory:", demo: true });
    const server = await serve(app, { port: 0 });
    const port = (server.address() as import("node:net").AddressInfo).port;
    const get = (path: string, host: string, init: RequestInit = {}) =>
      new Promise<{ status: number; headers: import("node:http").IncomingHttpHeaders; body: string }>((ok, fail) => {
        const req = (require("node:http") as typeof import("node:http")).request(
          { host: "127.0.0.1", port, path, method: init.method ?? "GET", headers: { host, ...(init.headers as Record<string, string>) } },
          (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => ok({ status: res.statusCode ?? 0, headers: res.headers, body }));
          },
        );
        req.on("error", fail);
        if (init.body) req.write(init.body);
        req.end();
      });
    try {
      expect((await get("/", "cadenca.example")).status).toBe(200);
      expect((await get("/", "www.cadenca.example")).status).toBe(200);
      expect((await get("/", "evil.example")).status).toBe(421);
      const form = { "content-type": "application/x-www-form-urlencoded" };
      expect((await get("/auth/password", "cadenca.example", { method: "POST", headers: form, body: "password=nope" })).status).toBe(401);
      const ok = await get("/auth/password", "cadenca.example", { method: "POST", headers: form, body: "password=correct+horse+battery" });
      expect(ok.status).toBe(303);
      const cookie = String(ok.headers["set-cookie"]);
      expect(cookie).toMatch(/HttpOnly; SameSite=Strict.*Secure/);
      const session = cookie.split(";")[0];
      expect((await get("/app", "cadenca.example", { headers: { cookie: session } })).status).toBe(200);
      const info = JSON.parse((await get("/api/v1/assistant", "cadenca.example", { headers: { cookie: session } })).body);
      expect(info.configured).toBe(false);
      const chat = await get("/api/v1/assistant/chat", "cadenca.example", { method: "POST", headers: { cookie: session, "content-type": "application/json", "x-cadenca-console": "1" }, body: '{"message":"hi"}' });
      expect(chat.status).toBe(503);
      expect((await get("/api/v1/assistant", "cadenca.example")).status).toBe(401);
    } finally {
      await new Promise((r) => server.close(r));
      app.close();
      delete process.env.CADENCA_PUBLIC_URL;
      delete process.env.CADENCA_ADMIN_PASSWORD;
      if (saved.key) process.env.ANTHROPIC_API_KEY = saved.key;
      if (saved.tok) process.env.ANTHROPIC_AUTH_TOKEN = saved.tok;
    }
  });
});
