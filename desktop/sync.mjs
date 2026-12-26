import https from "node:https";
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
export function check(host) {
  if (
    isIP(host) !== 4 ||
    !/^(127\.0\.0\.1$|10\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
      host,
    )
  )
    throw Error();
}
export function listen(
  store,
  { host = "127.0.0.1", port = 9467, key, cert, peers, pfx },
) {
  check(host);
  const server = https.createServer(
    {
      ...(pfx
        ? { pfx: Buffer.from(pfx, "base64"), passphrase: "" }
        : { key, cert }),
      minVersion: "TLSv1.3",
      maxHeaderSize: 4096,
    },
    async (req, res) => {
      try {
        const id = req.headers["x-device"],
          token = peers[id];
        if (
          req.method !== "POST" ||
          req.url !== "/v1" ||
          typeof token !== "string" ||
          token.length < 32 ||
          !timingSafeEqual(
            Buffer.from(token),
            Buffer.from(req.headers.authorization || ""),
          )
        )
          throw Error();
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 1048576) throw Error();
        }
        const packet = JSON.parse(body);
        if (packet.events.length > 250) throw Error();
        if (peers[id] !== token) throw Error();
        store.receive(packet, id);
        server.emit("received");
        res.writeHead(204).end();
      } catch {
        res.writeHead(403).end();
      }
    },
  );
  server.requestTimeout = 15000;
  return server.listen(port, host);
}
export async function upload(store, { host, port = 9467, cert, token }) {
  check(host);
  const p = store.packet();
  const bytes = await new Promise((ok, fail) => {
    let before = 0;
    const req = https.request(
      {
        host,
        port,
        ca: cert,
        minVersion: "TLSv1.3",
        method: "POST",
        path: "/v1",
        headers: { authorization: token, "x-device": store.id },
      },
      (res) => {
        res.resume();
        res.statusCode === 204
          ? ok(res.socket.bytesWritten + res.socket.bytesRead - before)
          : fail(Error());
      },
    );
    req.on("socket", (s) => {
      before = s.bytesRead + s.bytesWritten;
    });
    req.on("error", fail);
    req.setTimeout(15000, () => req.destroy());
    req.end(JSON.stringify(p));
  });
  store.ack(p);
  return bytes;
}
