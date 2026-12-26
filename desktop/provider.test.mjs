import test from "node:test";
import assert from "node:assert/strict";
import { windows, official } from "../server/official.ts";
test("14,36", async () => {
  const w = {
    usedPercent: 22.3,
    resetsAt: 2000000000,
    windowDurationMins: 300,
  };
  assert.equal(
    windows({
      rateLimitsByLimitId: {
        a: { primary: w, secondary: { ...w, windowDurationMins: 10080 } },
        b: { primary: w },
      },
    }).length,
    3,
  );
  await assert.rejects(
    official({ start: async () => {}, request: async () => ({}), stop() {} }),
  );
});
