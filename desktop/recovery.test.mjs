import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { recover, delta } from "../server/recovery.ts";
const dir = fs.mkdtempSync(process.env.TEMP + "/qm-");
export const row = (n, i) =>
  JSON.stringify({
    timestamp: new Date(1e12 + i).toISOString(),
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          total_tokens: n,
          input_tokens: n - 5,
          cached_input_tokens: 1,
          output_tokens: 5,
          reasoning_output_tokens: 3,
        },
      },
    },
  });
test("01–11,30,31,32,39", async () => {
  const f = dir + "/a.jsonl";
  fs.writeFileSync(
    f,
    [
      "bad",
      JSON.stringify({
        type: "session_meta",
        payload: { id: "s", source: { subagent: {} }, forked_from_id: "f" },
      }),
      JSON.stringify({ type: "response_item", payload: "SECRET" }),
      row(10, 1),
      row(20, 2),
      row(12, 3),
      '{"',
    ].join("\n"),
  );
  const set = new Set(),
    save = (e) => {
      assert.ok(e.sub && e.fork);
      assert.ok(!JSON.stringify(e).includes("SECRET"));
      if (set.has(e.t)) return false;
      set.add(e.t);
      return true;
    };
  const a = await recover(dir, save, () => {});
  assert.deepEqual(
    [a.valid, a.invalid, a.partial, a.tokens, a.baseline, a.gaps],
    [3, 1, 1, 10, 10, 1],
  );
  fs.copyFileSync(f, dir + "/b.jsonl");
  assert.equal((await recover(dir, save, () => {})).duplicates, 6);
  assert.equal(delta([0, 0, 0, 0, 0], [10, 5, 1, 5, 3])[0], 10);
});
