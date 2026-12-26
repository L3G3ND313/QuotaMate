import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { interval } from "./math.mjs";
import { loop } from "./diagnostic.mjs";
import { open } from "./store.mjs";
import { check } from "./sync.mjs";
import { discover, summary } from "./history.mjs";
import { recover } from "../dist-server/recovery.js";
import { windows } from "../dist-server/official.js";
const dir = () => fs.mkdtempSync(process.env.TEMP + "/qm2-");
const a = { t: 1000000, used: 1000, reset: 9000000, k: "codex/300" },
  b = { ...a, t: 1060000, used: 1100 };
const A = {
    t: 1030000,
    device: "a",
    from: a.t,
    d: [100, 80, 40, 20, 10],
    m: "gpt-5",
  },
  B = { ...A, device: "b", m: "gpt-4" };
const devices = ["a", "b"].map((id) => ({ id, seen: b.t }));
for (const [title, events, expected] of [
  ["only A", [A], { a: 80 }],
  ["only B", [B], { b: 80 }],
  ["concurrent", [A, B], { a: 40, b: 40 }],
  ["offline", [], {}],
  ["browser", [], {}],
  ["cloud", [], {}],
  ["historical", [{ ...A, device: null }], {}],
  ["multiple models", [A, { ...B, d: [300, 290, 0, 10, 1] }], { a: 20, b: 60 }],
  ["cached input", [A, { ...B, d: [100, 80, 80, 20, 0] }], { a: 40, b: 40 }],
  ["subagent", [{ ...A, sub: true }], { a: 80 }],
  ["fork", [{ ...A, fork: true }], {}],
]) {
  test(title, () => {
    const r = interval(a, b, events, devices, 8000);
    assert.deepEqual(r.shares, expected);
    assert.equal(
      r.unknown + Object.values(r.shares).reduce((x, y) => x + y, 0),
      100,
    );
  });
}
test("missing collector", () =>
  assert.equal(
    interval(a, b, [A], [devices[0], { id: "b", seen: 1 }], 8000).unknown,
    100,
  ));
test("late upload", () => {
  assert.equal(interval(a, b, [A], devices, 8000).shares.a, 80);
  assert.equal(interval(a, b, [A, B], devices, 8000).shares.a, 40);
});
test("reset", () =>
  assert.equal(
    interval(a, { ...b, t: a.reset, reset: 11000000 }, [A], devices, 8000)
      .change,
    null,
  ));
test("rounded unchanged", () =>
  assert.equal(
    interval(a, { ...b, used: a.used }, [A], devices, 8000).change,
    0,
  ));
test("missing samples", () =>
  assert.equal(
    interval(a, { ...b, t: b.t + 220000 }, [A], devices, 8000).unknown,
    100,
  ));
test("real schema parent and window_minutes", async () => {
  const root = dir();
  fs.mkdirSync(root + "/sessions");
  fs.writeFileSync(
    root + "/sessions/a.jsonl",
    [
      {
        type: "session_meta",
        payload: { id: "child", forked_from_id: "parent" },
      },
      { type: "session_meta", payload: { id: "parent" } },
      {
        timestamp: "2026-01-01T00:00:00Z",
        type: "event_msg",
        payload: {
          type: "token_count",
          info: { total_token_usage: { total_tokens: 5 } },
        },
      },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n") + "\n",
  );
  const results = [];
  assert.equal((await discover([root, root])).length, 1);
  await recover(
    root,
    (e) => results.push(e),
    () => {},
  );
  assert.equal(results[0].fork, true);
  assert.equal(summary(results).sessions, 1);
  assert.equal(
    windows({
      primary: { window_minutes: 300, used_percent: 8, resets_at: 1900000000 },
    })[0].used,
    800,
  );
});
test("paired TLS diagnostics", async () => {
  assert.ok((await loop(dir())) > 0);
  assert.throws(() => check("8.8.8.8"));
  check("100.100.10.1");
});
test("0.1.0 disposable migration", () => {
  const source =
    process.env.QM_ROOT + "/Backups/integration-1798309217750.sqlite";
  const copy = dir() + "/old.sqlite";
  if (fs.existsSync(source)) fs.copyFileSync(source, copy);
  else {
    const old = open(copy, "integration");
    old.db.exec(
      "insert into QuotaSnapshots values('test',1,0,123,'manual');pragma user_version=2",
    );
    old.db.close();
  }
  const s = open(copy, "integration");
  assert.equal(s.all("pragma user_version")[0].user_version, 4);
  assert.equal(
    s.all("select used from QuotaSnapshots where source='manual'")[0].used,
    123,
  );
  assert.equal(s.all("pragma integrity_check")[0].integrity_check, "ok");
  s.db.close();
});
import { spawnSync } from "node:child_process";
test("abrupt child exit while writing WAL", () => {
  const f = dir() + "/crash.sqlite";
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import {open} from './desktop/store.mjs';const s=open(process.env.CRASH_TEST,'test');s.run('insert into Budgets values(?,?)','first',5000);s.db.exec('begin immediate');s.run('insert into Budgets values(?,?)','unfinished',4000);process.exit(27)",
    ],
    { env: { ...process.env, CRASH_TEST: f }, windowsHide: true },
  );
  assert.equal(result.status, 27);
  const s = open(f, "test");
  assert.deepEqual(
    s.all("select k from Budgets").map((r) => r.k),
    ["first"],
  );
  assert.equal(s.all("pragma integrity_check")[0].integrity_check, "ok");
  s.db.close();
});
