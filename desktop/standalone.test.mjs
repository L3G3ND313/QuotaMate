import test from "node:test";
import assert from "node:assert/strict";
import { personal, calculate, period, localView } from "./local.mjs";
import { selectPeriod } from "./history.mjs";
import { open } from "./store.mjs";
import { recover } from "../dist-server/recovery.js";
import fs from "node:fs";
const id = "this";
const start = 1e12,
  day = 86400000;
const points = [0, 1, 2].map((n) => ({
  used: 100 * n,
  k: "codex/300",
  t: start + n * 60000,
  reset: start + 300 * 60000,
}));
const event = {
  device: id,
  t: start + 30000,
  m: "gpt-5",
  d: [100, 80, 40, 20, 5],
  from: start,
};
test("70/30/50", () => {
  const v = personal(7000, 3000, 5000);
  assert.deepEqual(
    [v.p.left, v.p.utilization, v.available, v.residual],
    [2000, 6000, 3000, 4000],
  );
  assert.ok(personal(9500, 2000, 4500).limited);
  assert.equal(personal(5000, 3500, 3000).p.left, -500);
  assert.equal(personal(4000, 4500, 5000).residual, -500);
  assert.ok(personal(4000, 4500, 5000).conflict);
  assert.equal(personal(7000, null, 5000).residual, null);
});
test("calibration requires clean exclusive evidence", () => {
  const r = period(points, [event], id, true, 125000);
  assert.equal(r.actual, 200);
  assert.equal(r.weight, 100);
  assert.equal(r.delay, 30000);
  assert.equal(calculate([r, r], { "gpt-5": 100 }), null);
  assert.equal(calculate([r, r, r], { "gpt-5": 100 }), 200);
  assert.equal(
    calculate([r, r, { ...r, train: false }], { "gpt-5": 100 }),
    null,
  );
  assert.throws(() =>
    period(points, [event, { ...event, device: "else" }], id, true, 125000),
  );
  assert.throws(() => period(points, [event], id, true, 10000));
  assert.throws(() =>
    period(points, [event, { ...event, m: "gpt-4" }], id, true, 125000),
  );
  assert.throws(() =>
    period(points, [{ ...event, broken: true, d: null }], id, true, 125000),
  );
});
test("local reconciliation without second user, independent evaluation and thresholds", () => {
  const s = open(":memory:", "x");
  for (const w of points)
    s.run(
      "insert into QuotaSnapshots values(?,?,?,?,'official')",
      w.k,
      w.t,
      w.reset,
      w.used,
    );
  const cache = {
    windows: [points.at(-1)],
    events: [{ ...event, device: s.id }],
  };
  const config = { period: 60, blue: 300, thresholds: [50] };
  let alerts = 0;
  const view = () =>
    localView(s, cache, config, () => alerts++, points[2].t).views["codex/300"];
  assert.equal(view().estimate, null);
  for (let n = 5; n >= 1; n--)
    s.run(
      "insert into LocalPeriods values(?,?)",
      start - n * day,
      JSON.stringify({
        k: points[0].k,
        model: event.m,
        start: start - n * day - 5000,
        end: start - n * day,
        weight: 100,
        actual: n === 1 ? 150 : 200,
        train: n !== 1,
        clean: true,
      }),
    );
  const r = view();
  assert.equal(r.estimate + r.residual, points[2].used);
  assert.equal(r.mae, 50);
  assert.equal(r.tests, 1);
  view();
  assert.equal(alerts, 1);
  s.db.close();
});
test("period filters and comparison", () => {
  const time = Date.parse("2026-03-05T05:00:00Z");
  const events = [0, 1, 2, 10, 40].map((n) => ({
    ...event,
    t: time - n * day,
  }));
  for (const [mode, count] of [
    ["today", 1],
    ["yesterday", 1],
    ["7", 3],
    ["30", 4],
    ["all", 5],
    ["custom", 2],
  ]) {
    const q = selectPeriod(
      events,
      [],
      { mode, start: "2026-03-04", end: "2026-03-05" },
      "Asia/Tehran",
      time,
    );
    assert.equal(q.events.length, count);
    if (mode === "today") assert.equal(q.previous, 100);
  }
  for (const mode of ["current", "previous"])
    assert.equal(
      selectPeriod(
        events,
        [
          { k: "codex/300", reset: time + 5 },
          { k: "codex/300", reset: time - day + 5 },
        ],
        { mode, key: "codex/300" },
      ).events.length,
      1,
    );
});
test("cancel without storing prompt and resume large history", async () => {
  const dir = fs.mkdtempSync(process.env.TEMP + "/fixture-"),
    f = dir + "/data.jsonl";
  const fd = fs.openSync(f, "w");
  fs.writeSync(
    fd,
    JSON.stringify({ type: "session_meta", payload: { id: "session" } }) + "\n",
  );
  for (let n = 1; n <= 12000; n++)
    fs.writeSync(
      fd,
      JSON.stringify({
        type: "event_msg",
        timestamp: new Date(start + n).toISOString(),
        payload: {
          type: "token_count",
          info: { total_token_usage: { total_tokens: n, input_tokens: n } },
        },
      }) + "\n",
    );
  fs.closeSync(fd);
  const ids = new Set(),
    save = (e) => {
      if (ids.has(e.t)) return false;
      ids.add(e.t);
      return true;
    };
  await recover(dir, save, () => {}, new Map(), undefined, {
    progress: () => {},
    stop: () => ids.size === 25,
  });
  assert.equal(ids.size, 25);
  const r = await recover(dir, save, () => {});
  assert.equal(r.duplicates, 25);
  assert.equal(ids.size, 12000);
});
