import test from "node:test";
import assert from "node:assert/strict";
import { infer, ranges, reconcile } from "./local.mjs";
import { open } from "./store.mjs";
const event = (from, t, m = "gpt-5") => ({
  s: "abc",
  m,
  t,
  from,
  d: [100, 80, 40, 20, 5],
});
const samples = (used) => used.map((u, i) => ({ t: 1000 + i * 100, used: u }));
function estimate(series, events, gap = 100) {
  return infer(series, events, series.at(-1), 5000, gap);
}
test("17 uncertainty and 13 negative remaining", () => {
  assert.deepEqual(ranges(3000, 5000, 500, 800), {
    local: [500, 800],
    other: [2200, 2500],
    left: [4200, 4500],
  });
  assert.deepEqual(ranges(8000, 5000, 5200, 6800).left, [-1800, -200]);
  assert.equal(ranges(3000, 5000, 0, 3200), null);
});
test("04 07 08 09 12 16 mixed concurrent activity and delayed rounded account changes are not a local point", () => {
  const x = estimate(samples([1400, 1400, 1700, 1700, 2100]), [
    event(1000, 1100),
    event(1000, 1100, "gpt-6"),
  ]);
  assert.equal(x.point, null);
  assert.deepEqual(x.bounds.local, [0, 400]);
  assert.deepEqual(x.bounds.other, [1700, 2100]);
  assert.equal(x.coverage, 10000);
  assert.equal(estimate(samples([1400, 1700]), []).coverage, null);
});
test("11 gaps keep partial coverage, decreases invalidate envelope", () => {
  const x = estimate(
    [
      { t: 1000, used: 1000 },
      { t: 1100, used: 1100 },
      { t: 1600, used: 1500 },
    ],
    [event(1000, 1100), event(1100, 1600)],
  );
  assert.equal(x.coverage, 5000);
  assert.deepEqual(
    estimate(samples([1400, 1200, 1600]), [event(1000, 1100)]).bounds.local,
    [0, 1600],
  );
});
test("12 matched idle controls and repeat activity without exclusive training", () => {
  const list = [],
    events = [];
  let used = 1000;
  for (let i = 0; i <= 24; i++) {
    if (i % 6 === 2) used += 300;
    list.push({ t: 1000 + 100 * i, used });
    if (i % 6 === 1) events.push(event(1000 + 100 * (i - 1), 1000 + 100 * i));
  }
  const r = estimate(list, events);
  assert.equal(r.point, 1200);
  assert.equal(r.profiles.length, 1);
});
test("01 02 03 10 historical reset jitter, another account window, weekly and five hours", () => {
  const s = open(":memory:", "local"),
    t = 1.8e12;
  for (const minutes of [300, 10080]) {
    const k = "codex/" + minutes,
      reset = t + 50000,
      w = { k, t, reset, used: 1200 };
    for (const [time, end] of [
      [t - 6000, reset + 1000],
      [t - 5000, reset + 3600000],
      [t, reset],
    ])
      s.run(
        "insert into QuotaSnapshots values(?,?,?,?,?)",
        k,
        time,
        end,
        1200,
        "history",
      );
    const rec = reconcile(
      s,
      [t - 6000, t - 5000].map((time) => ({
        ...event(time - 10, time),
        device: s.id,
      })),
      w,
      {},
    );
    assert.equal(rec.start, reset - 60000 * minutes);
    assert.equal(rec.observed.sums[0], 100);
    assert.equal(rec.timeline.length, 1);
  }
  s.db.close();
});

test("late correction kept distinct from other resets", () => {
  const s = open(":memory:", "local"),
    t = 1.8e12,
    k = "codex/300",
    reset = t + 50000;
  s.run(
    "insert into QuotaSnapshots values(?,?,?,?,?)",
    k,
    t - 1,
    reset + 3600000,
    500,
    "history",
  );
  assert.equal(
    reconcile(
      s,
      [{ ...event(t - 1, t), device: s.id }],
      { k, t, reset, used: 1000 },
      {},
    ).observed.sums,
    null,
  );
  s.db.close();
});
