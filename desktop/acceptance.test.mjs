import test from "node:test";
import assert from "node:assert/strict";
import { open } from "./store.mjs";
import { dashboard } from "./math.mjs";
import { recover } from "../dist-server/recovery.js";
import { windows } from "../dist-server/official.js";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
const event = (t, n, s = "a") => ({
  s: s.repeat(64),
  t,
  a: [n, n, 0, 0, 0],
  last: null,
  live: false,
  sub: false,
  fork: false,
  m: "?",
});
const row = (t, n) =>
  JSON.stringify({
    type: "event_msg",
    timestamp: new Date(t).toISOString(),
    payload: {
      type: "token_count",
      info: { total_token_usage: { total_tokens: n, input_tokens: n } },
    },
  });
function setup() {
  const db = open(":memory:", "one");
  const dir = fs.mkdtempSync(process.env.TEMP + "/test-");
  const file = dir + "/test.jsonl";
  const meta = JSON.stringify({
    type: "session_meta",
    payload: { id: "session" },
  });
  const cursors = new Map();
  const scan = () =>
    recover(
      dir,
      (e) => db.add({ ...e, live: false }),
      () => {},
      cursors,
    );
  return { file, scan, db, cursors, meta };
}
test("01,02,04,39 partial resumes", async () => {
  const { file, scan, db, cursors, meta } = setup();
  const second = row(2, 400);
  fs.writeFileSync(
    file,
    meta + "\n" + row(1, 100) + "\n" + second.slice(0, 20),
  );
  assert.equal((await scan()).partial, 1);
  fs.appendFileSync(file, second.slice(20) + "\n");
  assert.equal((await scan()).tokens, 300);
  cursors.clear();
  const report = await scan();
  assert.deepEqual(
    [
      report.files,
      report.processed,
      report.duplicates,
      report.tokens,
      report.first,
      report.end,
    ],
    [1, 1, 2, 0, 1, 2],
  );
  assert.equal(db.events().length, 2);
});
test("03,05,11,40 reset and unknown ownership", async () => {
  const { file, scan, db, meta } = setup();
  fs.writeFileSync(
    file,
    [meta, "{bad", row(1, 200), row(2, 100), row(3, 101), ""].join("\n"),
  );
  const report = await scan();
  assert.deepEqual(
    [report.invalid, report.baseline, report.gaps, report.tokens],
    [1, 200, 1, 1],
  );
  assert.ok(db.events().every((e) => e.device === null));
});
test("08–10 fork copied prefix and separate subagent", () => {
  const db = open(":memory:", "one");
  db.add(event(1, 100));
  db.add(event(2, 110));
  assert.equal(db.add({ ...event(2, 110, "b"), fork: true }), false);
  db.add({ ...event(3, 115, "b"), fork: true });
  db.add({ ...event(4, 120, "b"), fork: true });
  db.add({ ...event(5, 1, "c"), sub: true });
  db.add({ ...event(6, 5, "c"), sub: true });
  assert.deepEqual(
    db.events().map((e) => e.d?.[0]),
    [undefined, 10, undefined, 5, undefined, 4],
  );
});
test("14,17,23,34,35 late evidence recalculates both windows without duplicate alerts", () => {
  const db = open(":memory:", "one"),
    t = Date.now() - 4000;
  db.run("update Devices set owner=0");
  for (const k of ["a", "b"])
    for (const [dt, v] of [
      [0, 0],
      [3000, 6000],
    ])
      db.run(
        "insert into QuotaSnapshots values(?,?,?,?,'official')",
        k,
        t + dt,
        t + 50000,
        v,
      );
  let alerts = 0;
  const go = () => dashboard(db, 9000, 180000, () => alerts++);
  assert.equal(go().windows[0].unknown, 6000);
  db.add({ ...event(t + 2000, 110), live: true });
  db.add({ ...event(t, 100), live: true });
  for (const w of go().windows) {
    assert.equal(w.unknown, 600);
    assert.equal(w.people[0].left, -400);
  }
  go();
  assert.equal(alerts, 12);
});
test("25–28 reopen after rollback and migrate from v1", () => {
  const f = process.env.TEMP + "/" + randomUUID();
  const a = open(f, "one");
  assert.throws(() =>
    a.tx(() => {
      a.add(event(1, 1));
      throw Error();
    }),
  );
  a.db.exec("drop table Analytics;pragma user_version=1");
  a.db.close();
  const b = open(f, "one");
  assert.equal(b.id, a.id);
  assert.equal(b.events().length, 0);
  assert.deepEqual(b.all("select * from Analytics"), []);
  assert.throws(() => open(f, "two"));
});
test("36 credits independent", () => {
  const w = windows({
    rateLimits: {
      credits: { balance: "12.6" },
      primary: {
        usedPercent: 4,
        windowDurationMins: 300,
        resetsAt: 2000000000,
      },
    },
  });
  assert.equal(w[0].credit, "12.6");
  assert.equal(w[0].used, 400);
});
