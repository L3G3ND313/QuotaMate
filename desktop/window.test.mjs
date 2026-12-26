import test from "node:test";
import assert from "node:assert/strict";
import { open } from "./store.mjs";
import { reconcile, localView } from "./local.mjs";
test("window UTC, origins, scope, confirmation, duplicate, reset, zero and no training", () => {
  const s = open(":memory:", "one"),
    k = "codex/300",
    t = Date.parse("2026-12-26T22:30:00+03:30"),
    reset = t + 60000,
    w = { k, t, reset, used: 1700 };
  const e = {
    id: "a",
    s: "session",
    device: null,
    t: t - 600000,
    from: t - 700000,
    d: [100, 80, 40, 20, 5],
    m: "model",
  };
  s.run("insert into Origins values(?,?)", e.id, s.id);
  for (const [stamp, source, used] of [
    [e.t, "history", 1400],
    [e.t, "history", 1400],
    [t, "history", 1600],
    [t, "official", 1700],
  ])
    s.run(
      "insert or ignore into QuotaSnapshots values(?,?,?,?,?)",
      k,
      stamp,
      reset,
      used,
      source,
    );
  const c = { device: s.id, scope: s.scope, until: t };
  const read = (events, consent = c, window = w) =>
    localView(
      s,
      { windows: [window], events },
      { period: 60, confirmedHistory: { [k + ":" + reset]: consent } },
      () => {},
      t,
    ).views[k];
  assert.equal(new Date(e.t).toISOString(), "2026-12-26T18:50:00.000Z");
  const x = read([e], { ...c, scope: "two" });
  assert.equal(x.tokens, null);
  assert.equal(x.pending.sums[0], 100);
  assert.equal(x.timeline.length, 1);
  assert.equal(read([e], { ...c, device: "other" }).tokens, null);
  const y = read([e, { ...e, device: "foreign" }]);
  assert.equal(y.start, reset - 300 * 60000);
  assert.deepEqual(y.observed.sums, [100, 80, 40, 20]);
  assert.equal(y.tokens, 100);
  assert.equal(y.observed.sessions, 1);
  assert.deepEqual(
    y.timeline.map((v) => v.used),
    [1400, 1700],
  );
  assert.equal(y.estimate, null);
  assert.equal(y.residual, null);
  assert.equal(read([{ ...e, d: [0, 0, 0, 0, 0] }]).tokens, 0);
  assert.equal(read([]).tokens, null);
  assert.equal(
    reconcile(s, [e], { ...w, reset: reset + 300 * 60000 }, {}).pending
      .sessions,
    0,
  );
  assert.equal(read([{ ...e, from: y.start - 1 }]).tokens, null);
  s.db.close();
});
