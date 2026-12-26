import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { group } from "./group.mjs";
import { open } from "./store.mjs";
import { listen, upload } from "./sync.mjs";
test("20–22 TLS", async () => {
  const a = open(":memory:", "x"),
    b = open(":memory:", "x"),
    token = "1".repeat(48),
    { cert, pfx } = group("127.0.0.1");
  a.add({
    s: "a".repeat(64),
    t: 1,
    a: [1, 1, 0, 0, 0],
    m: "?",
    fork: false,
    sub: false,
    live: true,
    last: null,
  });
  const server = listen(b, {
    port: 0,
    pfx,
    cert,
    peers: { [a.id]: token },
  });
  try {
    await once(server, "listening");
    const remote = {
      host: "127.0.0.1",
      port: server.address().port,
      cert,
      token,
    };
    await assert.rejects(upload(a, { ...remote, token: "0".repeat(48) }));
    assert.equal(a.packet().events.length, 1);
    await upload(a, remote);
    await upload(a, remote);
    assert.equal(b.events().length, 1);
    assert.equal(a.packet().events.length, 0);
  } finally {
    server.close();
  }
});
