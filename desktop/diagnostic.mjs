import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { once } from "node:events";
import { open } from "./store.mjs";
import { group, invite, join } from "./group.mjs";
import { listen, upload } from "./sync.mjs";
import assert from "node:assert/strict";
export async function loop(folder) {
  const a = open(path.join(folder, "مرکز.sqlite"), "test"),
    b = open(path.join(folder, "دوم.sqlite"), "test");
  const c = group("127.0.0.1"),
    { code, token } = invite(c, b.id, "test");
  assert.throws(() => join(code, a.id, "test"));
  assert.throws(() => join(code, b.id, "different"));
  c.peers[b.id] = token;
  const server = listen(a, { ...c, port: 0 });
  try {
    await once(server, "listening");
    const remote = { ...join(code, b.id, "test"), port: server.address().port };
    const e = {
      s: "a".repeat(64),
      m: "?",
      live: false,
      t: 1,
      a: [1, 1, 0, 0, 0],
      sub: false,
      fork: false,
      last: null,
    };
    b.add(e);
    const p = b.packet();
    await assert.rejects(upload(b, { ...remote, token: "0".repeat(64) }));
    assert.equal(b.packet().events.length, 1);
    const traffic = await upload(b, remote);
    assert.equal(a.receive(p, b.id), 0);
    assert.equal(b.packet().events.length, 0);
    delete c.peers[b.id];
    await assert.rejects(upload(b, remote));
    b.add({ ...e, t: 2 });
    c.peers[b.id] = token;
    await upload(b, remote);
    assert.equal(a.events().length, 2);
    a.run("vacuum into ?", path.join(folder, "پشتیبان.sqlite"));
    const restored = open(path.join(folder, "پشتیبان.sqlite"), "test");
    assert.equal(restored.events().length, 2);
    assert.equal(
      restored.all("pragma integrity_check")[0].integrity_check,
      "ok",
    );
    restored.db.close();
    return traffic;
  } finally {
    server.closeAllConnections();
    server.close();
    a.db.close();
    b.db.close();
  }
}
export async function diagnose(root, data, app) {
  const report = [
    "# بررسی محلی QuotaMate",
    "سیستم " + os.release() + " • " + process.arch,
    "Electron " +
      process.versions.electron +
      " • Node " +
      process.versions.node +
      " • SQLite " +
      process.versions.sqlite,
    "اجرای برنامه PASS",
    "معماری اصلی " +
      (process.env.QM_ARCH || "—") +
      " • نسخهٔ سیستم " +
      (process.env.QM_BUILD || "—"),
    process.env.QM_ARCH === process.arch
      ? "تطبیق معماری PASS"
      : "تطبیق معماری FAIL",
    "اتصال واقعی دو رایانه NOT TESTED",
    "سهمیهٔ واقعی NOT TESTED",
  ];
  try {
    const bytes = await loop(data);
    report.push(
      "پایگاه، پشتیبان، بازیابی، جفت‌سازی، TLS محلی، رد کد نادرست، قطع مجوز و ارسال مجدد PASS",
      "بایت ارسال و دریافت یک درخواست موفق در سوکت برنامه بدون سربار TLS " +
        bytes,
    );
  } catch (e) {
    report.push("آزمون یکپارچهٔ محلی FAIL • " + (e.code || e.name));
  }
  report.push(
    "حافظهٔ مقیم فرایندها به کیلوبایت " +
      app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0),
  );
  fs.writeFileSync(
    path.join(root, "Logs", "diagnostic-" + path.basename(data) + ".md"),
    report.join("\n"),
  );
}
