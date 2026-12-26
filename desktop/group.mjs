import { execFileSync } from "node:child_process";
import { randomBytes, X509Certificate } from "node:crypto";
import { fileURLToPath } from "node:url";
import { check } from "./sync.mjs";
import tls from "node:tls";
export const uuid = (s) =>
  typeof s === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
export function group(host) {
  check(host);
  const pfx = execFileSync(
    process.env.SystemRoot +
      "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      fileURLToPath(new URL("./certificate.ps1", import.meta.url)),
      host,
    ],
    { encoding: "ascii", windowsHide: true, timeout: 20000 },
  ).trim();
  const context = tls.createSecureContext({
    pfx: Buffer.from(pfx, "base64"),
    passphrase: "",
  });
  const cert = new X509Certificate(context.context.getCertificate()).toString();
  return { role: "server", host, pfx, cert, peers: {} };
}
export function invite(c, device, scope) {
  if (!uuid(device) || c.peers[device]) throw Error();
  const token = randomBytes(32).toString("hex");
  const code = Buffer.from(
    JSON.stringify({
      version: 2,
      scope,
      device,
      host: c.host,
      cert: c.cert,
      token,
    }),
  ).toString("base64url");
  return { code, token };
}
export function join(code, id, scope) {
  if (typeof code !== "string" || code.length > 12000) throw Error();
  const p = JSON.parse(Buffer.from(code.trim(), "base64url").toString());
  if (
    p.version !== 2 ||
    p.scope !== scope ||
    p.device !== id ||
    !/^[a-f0-9]{64}$/.test(p.token)
  )
    throw Error();
  check(p.host);
  const cert = new X509Certificate(p.cert);
  if (!cert.checkIP(p.host) || Date.parse(cert.validTo) < Date.now())
    throw Error();
  return {
    role: "remote",
    host: p.host,
    cert: cert.toString(),
    token: p.token,
  };
}
