import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { hash, delta, modelPattern } from "../dist-server/recovery.js";
const validId = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const vec = (a) =>
  Array.isArray(a) &&
  a.length === 5 &&
  a.every((n) => Number.isSafeInteger(n) && n >= 0) &&
  a[2] <= a[1] &&
  a[4] <= a[3];
export function clean(e) {
  if (
    !validId(e.s) ||
    !Number.isSafeInteger(e.t) ||
    e.t < 1 ||
    e.t > Date.now() + 300000 ||
    !vec(e.a) ||
    !(e.last === null || vec(e.last)) ||
    typeof e.m !== "string" ||
    !(e.m === "?" || modelPattern.test(e.m)) ||
    typeof e.live !== "boolean" ||
    typeof e.fork !== "boolean" ||
    typeof e.sub !== "boolean"
  )
    throw Error("invalid");
  const { s, t, a, last, m, live, fork, sub } = e;
  return {
    s,
    t,
    a,
    last,
    m,
    live,
    fork,
    sub,
    ...(["fast", "standard", "priority", "default", "flex"].includes(e.speed)
      ? { speed: e.speed }
      : {}),
    ...(["low", "medium", "high", "xhigh", "minimal", "none"].includes(
      e.reasoning,
    )
      ? { reasoning: e.reasoning }
      : {}),
  };
}
export function open(file, scope) {
  if (!/^[a-zA-Z0-9_-]{1,48}$/.test(scope)) throw Error();
  const db = new DatabaseSync(file);
  const run = (q, ...p) => db.prepare(q).run(...p),
    all = (q, ...p) => db.prepare(q).all(...p);
  const tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const v = fn();
      db.exec("COMMIT");
      return v;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  db.exec(
    "PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;PRAGMA synchronous=FULL",
  );
  if (all("pragma user_version")[0].user_version === 0)
    tx(() =>
      db.exec(
        "CREATE TABLE AccountScopes(scope text primary key,id text);" +
          'CREATE TABLE Users(name text primary key);INSERT INTO Users VALUES ("MohammadHossein"),("Arsham");'.replaceAll(
            '"',
            "'",
          ) +
          "CREATE TABLE Devices(id text primary key,owner integer,seen integer);" +
          "CREATE TABLE Sessions(s text primary key);CREATE TABLE UsageEvents(id text primary key,s text,t integer,device text,body text);CREATE INDEX timeline ON UsageEvents(s,t);" +
          "CREATE TABLE QuotaSnapshots(k text,t integer,reset integer,used integer,source text,primary key(k,t,source));CREATE VIEW QuotaWindows AS SELECT DISTINCT k,reset FROM QuotaSnapshots;" +
          "CREATE TABLE Attributions(k text,t integer,body text,primary key(k,t));CREATE TABLE Budgets(k text primary key,blue integer);CREATE TABLE Alerts(id text primary key,t integer);" +
          "CREATE TABLE SyncQueue(id text primary key);CREATE TABLE AuditLog(t integer,action text);CREATE TABLE Calibration(t integer,body text);CREATE TABLE ImportRuns(t integer,body text);CREATE TABLE DataQualityIssues(t integer,reason text);PRAGMA user_version=1",
      ),
    );
  if (all("pragma user_version")[0].user_version === 1)
    tx(() =>
      db.exec(
        "create table Analytics(t integer,body text);pragma user_version=2",
      ),
    );
  if (all("pragma user_version")[0].user_version === 2)
    tx(() =>
      db.exec(
        "create table if not exists Comparisons(k text,t integer,device text,measured integer,estimated integer,primary key(k,t,device));create table if not exists ExternalUsage(t integer,kind text,amount text,unit text);create table if not exists DeviceLabels(id text primary key,name text);create table if not exists Presence(id text,t integer,primary key(id,t));create table if not exists Origins(event text primary key,device text);pragma user_version=3",
      ),
    );
  if (all("pragma user_version")[0].user_version === 3)
    tx(() =>
      db.exec(
        "create table if not exists LocalPeriods(t integer,body text);create table if not exists LocalEvidence(k text,t integer,computed integer,body text);create index if not exists localWindow on LocalEvidence(k,t);pragma user_version=4",
      ),
    );
  if (all("pragma user_version")[0].user_version !== 4) throw Error();
  if (!all("select * from AccountScopes").length)
    run("insert into AccountScopes values(?,?)", scope, randomUUID());
  const account = all("select * from AccountScopes")[0];
  if (account.scope !== scope) throw Error();
  const id = account.id;
  function touch(device) {
    run(
      "insert or ignore into Presence values(?,?)",
      device,
      Math.floor(Date.now() / 30000) * 30000,
    );
    run(
      "insert into Devices values(?,null,?) on conflict(id) do update set seen=excluded.seen",
      device,
      Date.now(),
    );
  }
  touch(id);
  function add(raw, device = id) {
    return device === id && !db.isTransaction
      ? tx(() => insert(raw, device))
      : insert(raw, device);
  }
  function insert(raw, device) {
    const e = clean(raw);
    const key = hash(JSON.stringify([e.t, e.a]));
    const ok = run(
      "insert or ignore into UsageEvents values(?,?,?,?,?)",
      key,
      e.s,
      e.t,
      e.live ? device : null,
      JSON.stringify(e),
    ).changes;
    if (
      !ok &&
      device === id &&
      !e.live &&
      !all("select 1 from Origins where event=?", key).length
    ) {
      const old = all("select s,device from UsageEvents where id=?", key)[0];
      if (old.s !== e.s && !old.device) {
        run(
          "update UsageEvents set s=?,body=? where id=?",
          e.s,
          JSON.stringify(e),
          key,
        );
      }
    }
    if (ok) {
      run("insert into Origins values(?,?)", key, device);
      run("insert or ignore into Sessions values(?)", e.s);
      if (device === id) run("insert into SyncQueue values(?)", key);
    }
    return !!ok;
  }
  function packet(limit = 250) {
    return {
      scope,
      device: id,
      events:
        limit === -1
          ? all(
              "select body from UsageEvents where id in (select event from Origins where device=?) or (id not in (select event from Origins) and id in (select id from SyncQueue))",
              id,
            ).map((r) => clean(JSON.parse(r.body)))
          : all(
              "select body from SyncQueue join UsageEvents using(id) order by SyncQueue.rowid limit ?",
              limit,
            ).map((r) => clean(JSON.parse(r.body))),
    };
  }
  function receive(p, expected) {
    if (
      p.scope !== scope ||
      p.device !== expected ||
      typeof expected !== "string" ||
      !/^[a-f0-9-]{36}$/.test(expected) ||
      !Array.isArray(p.events)
    )
      throw Error();
    return tx(() => {
      touch(expected);
      return p.events.filter((e) => add(e, expected)).length;
    });
  }
  function ack(p) {
    tx(() => {
      for (const e of p.events)
        run(
          "delete from SyncQueue where id=?",
          hash(JSON.stringify([e.t, e.a])),
        );
    });
  }
  function events() {
    const prev = new Map();
    return all("select * from UsageEvents order by t,id").map((r) => {
      const e = JSON.parse(r.body),
        before = prev.get(e.s);
      prev.set(e.s, e);
      const d = before && before.t < e.t ? delta(before.a, e.a) : null;
      return {
        ...e,
        id: r.id,
        device: r.device,
        d,
        from: before?.t,
        quality: !before ? "مبنای تاریخی" : !d ? "ناپیوسته" : "مشاهده‌شده",
      };
    });
  }
  return {
    id,
    scope,
    db,
    run,
    all,
    tx,
    add,
    touch,
    packet,
    receive,
    ack,
    events,
  };
}
