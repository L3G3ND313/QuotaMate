import test from "node:test";
import assert from "node:assert/strict";
import { open } from "./store.mjs";
import { randomUUID } from "node:crypto";
test("08,21–32", () => {
  const f = process.env.TEMP + "/" + randomUUID();
  let a = open(f, "one"),
    b = open(":memory:", "one");
  const e = (t) => ({
    s: "a".repeat(64),
    t,
    a: [t, t, 0, 0, 0],
    m: "?",
    fork: false,
    sub: false,
    live: true,
    last: null,
    prompt: "SECRET",
    auth: "SECRET",
  });
  a.add(e(3));
  a.add(e(1));
  a.db.close();
  a = open(f, "one");
  const p = a.packet();
  assert.ok(!JSON.stringify(p).includes("SECRET"));
  assert.equal(b.receive(p, a.id), 2);
  assert.equal(b.receive(p, a.id), 0);
  a.ack(p);
  assert.equal(a.packet().events.length, 0);
  assert.throws(() => b.receive({ ...p, scope: "two" }, a.id));
  assert.throws(() => b.receive({ ...p, events: [e(2), {}] }, a.id));
  assert.equal(b.events().length, 2);
  b.add(e(2));
  assert.deepEqual(
    b.events().map((x) => x.d?.[0]),
    [undefined, 1, 1],
  );
  a.db.close();
  b.db.close();
});
