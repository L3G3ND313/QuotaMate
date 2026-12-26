import test from "node:test";
import assert from "node:assert/strict";
import { interval, budget, calibrate } from "./math.mjs";
const a = { t: 1, k: "a", reset: 100, used: 1 },
  b = { ...a, t: 5, used: 101 };
const e = { id: "a", t: 3, d: [5, 3, 2, 2, 1], device: "x", from: 2 },
  devices = [
    { id: "x", seen: 5 },
    { id: "y", seen: 5 },
  ];
test("12,13,14", () => {
  for (const v of [{ used: 0 }, { reset: 200, t: 101 }, { k: "b" }])
    assert.equal(interval(a, { ...b, ...v }, [], []).change, null);
});
test("15,16,34", () => {
  assert.equal(budget(5000, 2500).utilization, 5000);
  assert.equal(budget(5000, 5100).left, -100);
  assert.deepEqual(budget(5000, 5001).alerts, [50, 70, 85, 95, 100, 101]);
  assert.throws(() => budget(10001, 1));
});
test("17–20,35,40", () => {
  assert.equal(interval(a, b, [e], devices, 9000).shares.x, 90);
  assert.equal(interval(a, b, [], devices, 9000).unknown, 100);
  assert.equal(interval(a, b, [e], devices).unknown, 100);
  assert.equal(
    interval(a, b, [e], [...devices, { seen: -200000 }], 9000).unknown,
    100,
  );
  for (let i = 0; i < 10000; i += 11) {
    const r = interval(a, b, [e, { ...e, device: "y" }], devices, i);
    assert.equal(
      Object.values(r.shares).reduce((x, y) => x + y, r.unknown),
      100,
    );
    assert.equal(r.shares.x, r.shares.y);
  }
});
test("calibration", () => {
  const r = { model: "?", train: true, clean: true, weight: 2, actual: 10 };
  assert.equal(calibrate([r, { ...r, train: false, actual: 12 }])[0].bias, -2);
});
