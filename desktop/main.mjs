import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  ipcMain,
  dialog,
  safeStorage,
  nativeImage,
} from "electron";
import { analytics } from "./analytics.mjs";
import { powerMonitor } from "electron";
import { group, invite, join, uuid } from "./group.mjs";
import { discover, summary, selectPeriod } from "./history.mjs";
import { once } from "node:events";
import { period, localView } from "./local.mjs";
import { resolveCodexCommand } from "../dist-server/codex/binary.js";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { open } from "./store.mjs";
import { dashboard, calibrate } from "./math.mjs";
import { listen, upload } from "./sync.mjs";
import { recover } from "../dist-server/recovery.js";
import { windows, official } from "../dist-server/official.js";
process.env.QM_METADATA_ONLY = "1";
const env = process.env,
  root = env.QM_ROOT,
  data = env.QM_DATA,
  scope =
    env.QM_SCOPE && env.QM_SCOPE !== "unresolved"
      ? env.QM_SCOPE
      : data &&
          path.isAbsolute(data) &&
          fs.existsSync(path.join(data, "active.json"))
        ? JSON.parse(fs.readFileSync(path.join(data, "active.json"), "utf8"))
            .scope
        : env.QM_INSTALLED === "1"
          ? "local"
          : "unresolved";
if (
  !root ||
  !data ||
  !path.isAbsolute(root) ||
  !path.isAbsolute(data) ||
  !data.toLowerCase().startsWith(root.toLowerCase()) ||
  (env.QM_DEVELOPMENT_DRIVE &&
    !data.toUpperCase().startsWith(env.QM_DEVELOPMENT_DRIVE)) ||
  !fs.existsSync(data) ||
  !/^[-_a-zA-Z0-9]{1,48}$/.test(scope)
)
  process.exit(1);
const backups = env.QM_BACKUP || path.join(root, "Backups"),
  exportsDir = env.QM_EXPORT || path.join(root, "Data");
function providerAllowed() {
  try {
    return (
      !!env.QM_SOURCE &&
      /^[a-z]:\\/i.test(env.QM_SOURCE) &&
      fs.existsSync(env.QM_SOURCE) &&
      (!env.QM_DEVELOPMENT_DRIVE ||
        fs
          .realpathSync(env.QM_SOURCE)
          .toUpperCase()
          .startsWith(env.QM_DEVELOPMENT_DRIVE))
    );
  } catch {
    return false;
  }
}
app.setPath("userData", data);
app.setPath("sessionData", data);
app.setPath("crashDumps", root + "\\Logs");
app.setAppLogsPath(root + "\\Logs");
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("disable-background-networking");
if (!app.requestSingleInstanceLock()) process.exit(0);
async function boot() {
  await app.whenReady();
  if (process.argv.includes("--qm-diagnostics")) {
    const { diagnose } = await import("./diagnostic.mjs");
    await diagnose(root, data, app);
    app.quit();
    return;
  }
  const file = path.join(data, scope + ".sqlite"),
    pair = file + ".pair";
  const store = open(file, scope),
    { all, run } = store;
  if (env.QM_INSTALLED === "1" && !fs.existsSync(file + ".qm-owner"))
    fs.writeFileSync(file + ".qm-owner", "QuotaMate", { flag: "wx" });
  let credits = [],
    tray,
    win,
    busy = false,
    watch = false,
    provider = "خاموش",
    network = "مستقل",
    server,
    remote,
    attempt = 0,
    liveSince = Infinity,
    lastReport,
    refresh = true,
    cache;
  const cursors = new Map(),
    settings = file + ".json";
  const config = fs.existsSync(settings)
    ? JSON.parse(fs.readFileSync(settings, "utf8"))
    : { coverage: 0, period: 60 };
  function write(dest, value) {
    fs.writeFileSync(dest + ".new", value);
    fs.renameSync(dest + ".new", dest);
  }
  const save = () => write(settings, JSON.stringify(config));
  const binary = resolveCodexCommand();
  const hasCodex = binary.source !== "default";
  let filter = {},
    selection,
    series,
    watchers = [],
    reconcileTimer;
  let cancelled = false,
    progress = {},
    calibration = null,
    scanDuration = 0,
    local,
    scanStart;
  const inputs = (
    await discover(
      scope === "unresolved"
        ? [env.QM_SOURCE, env.QM_DEFAULT]
        : [env.QM_SOURCE],
    )
  ).map(({ name, count }) => ({ name, count }));
  let quitting = false,
    syncTimer,
    pollTimer,
    uploading = false,
    polling = false,
    stats;
  function persist(c) {
    if (!safeStorage.isEncryptionAvailable()) throw Error();
    write(pair, safeStorage.encryptString(JSON.stringify(c)));
  }
  function deviceName(s) {
    if (
      typeof s !== "string" ||
      !s.trim() ||
      s.length > 48 ||
      Array.from(s).some((ch) => ch.charCodeAt(0) < 32)
    )
      throw Error();
    return s.trim();
  }
  function startup(on) {
    app.setLoginItemSettings({
      openAtLogin: on,
      name: "QuotaMate",
      path: path.join(path.dirname(process.execPath), "QuotaMate.exe"),
      args: [],
    });
  }
  const notify = (_, n) =>
    new Notification({
      title: config.name || "QuotaMate",
      body: n === 101 ? "عبور از بودجه" : String(n) + "٪ از بودجه مصرف شد",
    }).show();
  const audit = (action) =>
    run("insert into AuditLog values(?,?)", Date.now(), action);
  const auth = async (message) =>
    (
      await dialog.showMessageBox(win, {
        message,
        buttons: ["لغو", "تأیید"],
        defaultId: 0,
        cancelId: 0,
      })
    ).response === 1;
  function stableReset(w, t) {
    const prior = all(
      "select reset from QuotaSnapshots where k=? and abs(reset-?)<=2000 and t<=? and reset>? order by t desc limit 1",
      w.k,
      w.reset,
      t,
      t,
    )[0];
    return prior?.reset ?? w.reset;
  }
  function sample(t, raw, source) {
    for (const w of windows(raw))
      run(
        "insert or ignore into QuotaSnapshots values(?,?,?,?,?)",
        w.k,
        t,
        stableReset(w, t),
        w.used,
        source,
      );
    refresh = true;
  }
  async function scan(backup, initial) {
    if (busy) throw Error();
    busy = true;
    cancelled = false;
    scanStart = Date.now();
    try {
      const roots = backup
        ? [backup]
        : [...new Set([env.QM_SOURCE, env.QM_DEFAULT].filter(Boolean))].flatMap(
            (h) =>
              ["sessions", "archived_sessions"].map((n) => path.join(h, n)),
          );
      if (initial && !backup) cursors.clear();
      const reports = [];
      if (scope !== "unresolved" && !backup) roots.splice(2);
      for (const dir of roots) {
        if (cancelled) break;
        if (
          !/^[a-z]:\\/i.test(dir) ||
          !fs.existsSync(dir) ||
          fs.lstatSync(dir).isSymbolicLink()
        )
          continue;
        const r = await recover(
          dir,
          (e) =>
            store.add({
              ...e,
              live:
                !backup &&
                !initial &&
                e.t >= liveSince &&
                e.t <= Date.now() &&
                scope !== "unresolved",
            }),
          (t, v) => sample(t, v, "history"),
          backup ? new Map() : cursors,
          undefined,
          {
            batch: store.tx,
            stop: () => cancelled,
            progress: (done, total) => {
              progress = { done, total };
              if (initial) win?.webContents.send("progress", progress);
            },
          },
        );
        reports.push(r);
        if (initial || backup || r.valid || r.invalid)
          run(
            "insert into ImportRuns values(?,?)",
            Date.now(),
            JSON.stringify(r),
          );
        if (calibration && (r.invalid || r.gaps || r.unsupported))
          calibration.interrupted = true;
        if (r.invalid || r.gaps)
          run(
            "insert into DataQualityIssues values(?,?)",
            Date.now(),
            "شکاف یا رکورد معیوب",
          );
      }
      lastReport = reports;
      if (initial || reports.some((r) => r.valid)) refresh = true;
    } finally {
      busy = false;
      scanDuration = Date.now() - scanStart;
      if (initial) win?.webContents.send("progress", null);
    }
  }
  function watchFiles() {
    for (const w of watchers) w.close();
    watchers = [];
    for (const home of new Set(
      scope === "unresolved"
        ? [env.QM_SOURCE, env.QM_DEFAULT]
        : [env.QM_SOURCE],
    ))
      for (const n of ["sessions", "archived_sessions"]) {
        if (!home) continue;
        try {
          const watcher = fs.watch(
            path.join(home, n),
            { recursive: true },
            (_, f) => {
              if (!f?.endsWith(".jsonl")) return;
              clearTimeout(reconcileTimer);
              reconcileTimer = setTimeout(() => {
                if (watch && !busy && !quitting)
                  scan(null, false).catch(() => audit("scan-error"));
              }, 2000);
            },
          );
          watcher.on("error", () => watcher.close());
          watchers.push(watcher);
        } catch {
          continue;
        }
      }
  }
  let pairing;
  function connect(c) {
    pairing = c;
    if (c.role === "server") {
      server = listen(store, c);
      server.on("received", () => (refresh = true));
      server.on("error", () => (network = "خطای سرور"));
      server.on("listening", () => (network = "مرکزی • " + c.host));
    } else {
      remote = c;
      network = "در انتظار ارسال";
    }
  }
  if (fs.existsSync(pair) && config.mode !== "offline")
    try {
      connect(JSON.parse(safeStorage.decryptString(fs.readFileSync(pair))));
    } catch {
      network = "بازیابی جفت‌سازی ناموفق بود";
    }
  async function sync() {
    if (uploading || quitting) return;
    clearTimeout(syncTimer);
    if (remote) {
      uploading = true;
      try {
        await upload(store, remote);
        network = "ارسال موفق";
        attempt = 0;
      } catch {
        network = "قطع ارتباط";
        attempt++;
      } finally {
        uploading = false;
      }
    }
    if (remote && !quitting)
      syncTimer = setTimeout(
        sync,
        Math.min(600000, 15000 * 2 ** attempt) + Math.random() * 2000,
      );
  }
  sync();
  async function poll(fail = 0) {
    if (polling || quitting) return;
    polling = true;
    clearTimeout(pollTimer);
    try {
      if (!providerAllowed()) throw Error();
      env.CODEX_HOME = env.QM_SOURCE;
      const rows = await official();
      credits = rows
        .filter((w) => w.credit !== null)
        .map((w) => [w.k, w.credit]);
      const t = Date.now();
      for (const w of rows)
        run(
          "insert or ignore into QuotaSnapshots values(?,?,?,?,'official')",
          w.k,
          t,
          stableReset(w, t),
          w.used,
        );
      provider = "متصل";
      refresh = true;
      fail = 0;
    } catch {
      if (calibration) calibration.interrupted = true;
      provider =
        "اتصال ممکن نیست. نصب Codex و ورود به حساب را بررسی کنید. تلاش دوباره خودکار است.";
      if (calibration) calibration.interrupted = true;
      fail++;
    }
    polling = false;
    if (!quitting)
      pollTimer = setTimeout(
        () => poll(fail),
        Math.min(3600, config.period * 2 ** fail) * 1000 + Math.random() * 3000,
      );
  }
  const choose = async (folder = false, ext = "json") => {
    const r = await dialog.showOpenDialog(win, {
      defaultPath: data,
      properties: [folder ? "openDirectory" : "openFile"],
      filters: [{ name: ext, extensions: [ext] }],
    });
    const f = r.filePaths[0];
    if (!f || !/^[a-z]:\\/i.test(fs.realpathSync(f))) throw Error();
    return f;
  };
  const read = async (ext) => fs.readFileSync(await choose(false, ext), "utf8");
  function state() {
    if (
      refresh ||
      cache?.windows.some(
        (w) =>
          !local?.views[w.k]?.stale &&
          (w.reset <= Date.now() ||
            Date.now() - w.t > (config.period * 3 + 5) * 1000),
      )
    ) {
      cache = dashboard(
        store,
        config.coverage,
        (config.period * 3 + 5) * 1000,
        null,
      );
      series = all(
        "select k,t,used,reset,source from QuotaSnapshots where source!='manual' order by t",
      );
      selection = selectPeriod(cache.events, series, filter, config.zone);
      stats = summary(selection.events, config.zone);
      local = localView(store, cache, config, notify);
      refresh = false;
    }
    const events = selection.events,
      { models, weeks, days } = stats,
      total = stats.sums[0],
      missing = stats.sessions + stats.broken;
    return {
      ...cache,
      local,
      progress,
      cancelled,
      scanDuration,
      calibration: calibration?.k,
      data,
      backups,
      exportsDir,
      hasCodex,
      series,
      previous: selection.previous,
      filter,
      trends: all(
        "select k,t,body from LocalEvidence order by rowid desc limit 100",
      ).map((r) => [r.k, r.t, JSON.parse(r.body).estimate]),
      events: events.slice(-100).reverse(),
      devices: all(
        "select Devices.*,DeviceLabels.name from Devices left join DeviceLabels using(id)",
      ),
      inputs,
      stats,
      mode: pairing?.role || config.mode || "standalone",
      paired: !!pairing,
      peers: Object.keys(pairing?.peers || {}),
      startup: !!config.startup,
      canPoll: providerAllowed(),
      models,
      weeks,
      days,
      total,
      missing,
      count: events.length,
      scope,
      id: store.id,
      network,
      provider,
      watch,
      busy,
      config,
      credits,
      lastReport,
      pending: all("select count(*) n from SyncQueue")[0].n,
      reports: all("select * from ImportRuns order by t desc limit 15").map(
        (r) => ({ ...JSON.parse(r.body), t: r.t }),
      ),
      history: all(
        "select * from QuotaSnapshots where source!='official' order by t desc limit 100",
      ),
      external: all("select * from ExternalUsage order by t desc limit 50"),
      comparisons: all(
        "select *,abs(measured-estimated) as error from Comparisons order by t desc limit 100",
      ),
      analytics: all("select * from Analytics order by t desc limit 10").map(
        (r) => ({ t: r.t, ...JSON.parse(r.body) }),
      ),
      localCount: all(
        "select count(*) n from UsageEvents where id in (select event from Origins where device=?) or (id not in (select event from Origins) and id in (select id from SyncQueue))",
        store.id,
      )[0].n,
      metrics: calibrate(
        all("select body from Calibration").map((r) => JSON.parse(r.body)),
      ),
      issues: all("select count(*) n from DataQualityIssues")[0].n,
    };
  }
  async function command(cmd, x) {
    switch (cmd) {
      case "filter":
        filter = x;
        refresh = true;
        return;
      case "cancel":
        cancelled = true;
        return;
      case "personal": {
        const name = String(x.name || "").trim();
        if (
          name.length > 48 ||
          !Number.isInteger(x.blue) ||
          x.blue < 1 ||
          x.blue > 9999
        )
          throw Error();
        config.name = name;
        config.blue = x.blue;
        config.ready = true;
        config.profile = 0;
        run("insert or replace into Budgets values(?,?)", "*", x.blue);
        run("update Devices set owner=0 where id=?", store.id);
        save();
        break;
      }
      case "preferences": {
        new Intl.DateTimeFormat("en", { timeZone: x.zone });
        config.zone = x.zone;
        config.alerts = !!x.alerts;
        config.thresholds = [50, 70, 85, 95, 100, 101].filter((n) =>
          x.thresholds.includes(n),
        );
        config.tray = !!x.tray;
        save();
        break;
      }
      case "csv": {
        const s = summary(store.events(), config.zone);
        const rows = Object.entries(s.days).map(([k, v]) => [k, v].join(","));
        const f = path.join(exportsDir, "usage-" + Date.now() + ".csv");
        fs.writeFileSync(f, "\uFEFFروز,توکن\r\n" + rows.join("\r\n"), {
          flag: "wx",
        });
        return f;
      }
      case "begin": {
        if (!watch || provider !== "متصل" || calibration) throw Error();
        if (
          !(await auth(
            "تأیید می‌کنید فقط این رایانه در دورهٔ اندازه‌گیری از حساب استفاده می‌کند؟",
          ))
        )
          return;
        const start = all(
          "select * from QuotaSnapshots where source='official' and k=? order by t desc limit 1",
          x.k,
        )[0];
        if (
          !start ||
          Date.now() - start.t > (config.period + 5) * 1000 ||
          start.reset <= Date.now()
        )
          throw Error();
        calibration = { ...start, train: !!x.train };
        break;
      }
      case "end": {
        const c = calibration;
        if (!c || !watch || provider !== "متصل" || c.interrupted) throw Error();
        if (
          !(await auth(
            "آیا در تمام مدت فقط این رایانه فعال بود و هیچ وقفه‌ای رخ نداد؟",
          ))
        ) {
          calibration = null;
          return;
        }
        if (busy) throw Error();
        await scan(null, false);
        const list = all(
          "select * from QuotaSnapshots where source='official' and k=? and t>=? order by t",
          c.k,
          c.t,
        );
        const record = period(
          list,
          store.events(),
          store.id,
          c.train,
          (config.period * 2 + 5) * 1000,
        );
        if (Date.now() - record.end > (config.period + 5) * 1000) throw Error();
        run(
          "insert into LocalPeriods values(?,?)",
          Date.now(),
          JSON.stringify(record),
        );
        calibration = null;
        break;
      }
      case "discard":
        calibration = null;
        break;
      case "finish":
        config.finished = true;
        save();
        break;
      case "switch": {
        if (
          !/^[a-zA-Z0-9_-]{1,48}$/.test(x) ||
          /^(con|nul|prn|aux|com\d|lpt\d)$/i.test(x)
        )
          throw Error();
        if (await auth("تغییر فضای حساب و راه‌اندازی دوباره؟")) {
          write(path.join(data, "active.json"), JSON.stringify({ scope: x }));
          env.QM_SCOPE = "unresolved";
          app.relaunch();
          app.quit();
        }
        return;
      }
      case "setup": {
        if (
          !["server", "remote", "standalone", "offline"].includes(x.mode) ||
          ![0, 1].includes(x.owner) ||
          !Number.isInteger(x.blue) ||
          x.blue < 1 ||
          x.blue > 9999
        )
          throw Error();
        if (pairing && x.mode !== pairing.role) throw Error();
        store.tx(() => {
          run(
            "insert or replace into DeviceLabels values(?,?)",
            store.id,
            deviceName(x.name),
          );
          run("update Devices set owner=? where id=?", x.owner, store.id);
          run("insert or replace into Budgets values('*',?)", x.blue);
        });
        Object.assign(config, {
          mode: x.mode,
          blue: x.blue,
          profile: x.owner,
          ready: true,
        });
        save();
        break;
      }
      case "rename":
        if (!uuid(x.id)) throw Error();
        run(
          "insert or replace into DeviceLabels values(?,?)",
          x.id,
          deviceName(x.name),
        );
        break;
      case "invite": {
        if (
          scope === "unresolved" ||
          !uuid(x.peer) ||
          x.peer === store.id ||
          remote ||
          (!pairing && fs.existsSync(pair))
        )
          throw Error();
        const c = pairing || group(x.host);
        const { token, code } = invite(c, x.peer, scope);
        if (!pairing) {
          connect(c);
          try {
            await once(server, "listening");
          } catch {
            pairing = undefined;
            throw Error();
          }
        }
        persist({ ...c, peers: { ...c.peers, [x.peer]: token } });
        c.peers[x.peer] = token;
        return code;
      }
      case "join": {
        if (
          scope === "unresolved" ||
          pairing ||
          fs.existsSync(pair) ||
          provider !== "خاموش"
        )
          throw Error();
        const c = join(x, store.id, scope);
        if (
          !(await auth(
            "ارسال خودکار فرادادهٔ مصرف این حساب و تاریخچه به " +
              c.host +
              " با تأیید گواهی گروه؟",
          ))
        )
          return;
        persist(c);
        connect(c);
        await sync();
        break;
      }
      case "probe":
        if (remote) {
          await sync();
          return network;
        }
        return server?.listening
          ? "سرور فعال است. این آزمون اتصال رایانهٔ دوم را ثابت نمی‌کند."
          : "اتصال پیکربندی نشده است.";
      case "remove": {
        if (
          x === store.id ||
          !uuid(x) ||
          !(await auth("حذف دستگاه و لغو مجوز آن؟ آمار قبلی حفظ می‌شود."))
        )
          return;
        if (pairing?.peers?.[x]) {
          const next = { ...pairing.peers };
          delete next[x];
          persist({ ...pairing, peers: next });
          delete pairing.peers[x];
        }
        run("delete from Devices where id=?", x);
        run("delete from DeviceLabels where id=?", x);
        break;
      }
      case "leave": {
        if (!(await auth("قطع اتصال و لغو جفت‌سازی این رایانه؟"))) return;
        if (pairing?.peers)
          for (const id of Object.keys(pairing.peers)) delete pairing.peers[id];
        clearTimeout(syncTimer);
        server?.closeAllConnections();
        server?.close();
        remote = pairing = server = undefined;
        if (fs.existsSync(pair))
          fs.renameSync(pair, pair + ".disabled-" + Date.now());
        network = "مستقل";
        config.mode = "standalone";
        save();
        break;
      }
      case "startup":
        if (
          await auth(
            "تغییر اجرای خودکار در ورود به ویندوز؟ این گزینه در رجیستری کاربر ویندوز ثبت می‌شود.",
          )
        ) {
          startup(!!x);
          config.startup = !!x;
          save();
        }
        break;
      case "background":
        if (x && !watch) throw Error();
        if (
          !x ||
          (await auth(
            "پایش همین مسیر در اجرای بعدی بدون درخواست مجدد ادامه پیدا کند؟",
          ))
        ) {
          config.resume = !!x;
          config.autoConnect = !!x;
          config.home = env.QM_SOURCE;
          save();
        }
        break;
      case "state":
        return state();
      case "watch":
      case "scan":
      case "backupFolder": {
        const folder = cmd === "backupFolder" ? await choose(true) : null;
        if (
          !(await auth(
            "فقط آمار نشست‌های این مسیرها خوانده شود؟\n" +
              (folder ||
                (scope === "unresolved"
                  ? [env.QM_SOURCE, env.QM_DEFAULT].join("\n")
                  : env.QM_SOURCE +
                    "\nتأیید می‌کنم تمام آمار این منبع مربوط به همین حساب است. اگر مطمئن نیستید لغو کنید.")) +
              "\nحساب انتخابی: " +
              scope,
          ))
        )
          return;
        await scan(folder, true);
        if (cancelled) return "متوقف شد. برای ادامه بازیابی را تکرار کنید.";
        if (cmd === "watch") {
          liveSince = Date.now();
          watch = true;
          watchFiles();
          void poll();
        }
        break;
      }
      case "stop":
        watch = false;
        calibration = null;
        for (const w of watchers) w.close();
        watchers = [];
        config.resume = false;
        config.autoConnect = false;
        save();
        break;
      case "poll":
        if (
          !providerAllowed() ||
          scope === "unresolved" ||
          config.mode === "remote" ||
          remote ||
          provider !== "خاموش"
        )
          throw Error();
        if (
          await auth(
            "اجرای Codex مجاز محلی برای این حساب و خواندن سهمیه تا خروج؟",
          )
        ) {
          provider = "در حال اتصال";
          void poll();
        }
        break;
      case "confirmHistory": {
        const w = cache.windows.find((w) => w.k + ":" + w.reset === x.key);
        if (!w || scope === "unresolved" || w.reset <= Date.now())
          throw Error();
        config.confirmedHistory ??= {};
        if (x.remove) delete config.confirmedHistory[x.key];
        else {
          const response = await dialog.showMessageBox(win, {
            type: "question",
            buttons: ["لغو", "تأیید"],
            defaultId: 0,
            cancelId: 0,
            message:
              "فقط اگر همه سوابق محلی این بازه تا زمان نمونه و نمونه‌های تاریخی مربوط به همین حساب و رایانه هستند تأیید کنید. در صورت کپی یا اختلاط حساب‌ها لغو کنید.",
          });
          if (response.response !== 1) return;
          config.confirmedHistory[x.key] = {
            device: store.id,
            scope,
            until: w.t,
          };
        }
        save();
        break;
      }
      case "owner":
        if (![0, 1, null].includes(x.owner)) throw Error();
        run("update Devices set owner=? where id=?", x.owner, x.id);
        break;
      case "budget":
        if (!Number.isInteger(x.blue) || x.blue < 1 || x.blue > 9999)
          throw Error();
        run("insert or replace into Budgets values(?,?)", x.k, x.blue);
        break;
      case "config":
        if (
          !Number.isInteger(x.period) ||
          x.period < 60 ||
          x.period > 3600 ||
          !Number.isInteger(x.coverage) ||
          x.coverage < 0 ||
          x.coverage > 10000
        )
          throw Error();
        config.coverage = x.coverage;
        config.period = x.period;
        save();
        break;
      case "external": {
        if (
          !["Work", "Cloud", "Other"].includes(x.kind) ||
          !["credit", "usd", "percent", "token"].includes(x.unit) ||
          !/^\d{1,12}(\.\d{1,6})?$/.test(x.amount)
        )
          throw Error();
        run(
          "insert into ExternalUsage values(?,?,?,?)",
          Date.now(),
          x.kind,
          x.amount,
          x.unit,
        );
        break;
      }
      case "compare": {
        const { k, t, device, measured } = x;
        if (
          !uuid(device) ||
          !Number.isInteger(measured) ||
          measured < 0 ||
          measured > 10000
        )
          throw Error();
        const result = JSON.parse(
          all("select body from Attributions where k=? and t=?", k, t)[0].body,
        );
        const value = result.shares[device];
        if (!Number.isInteger(value)) throw Error();
        run(
          "insert or replace into Comparisons values(?,?,?,?,?)",
          k,
          t,
          device,
          measured,
          value,
        );
        break;
      }
      case "manual":
        if (!Number.isInteger(x.used) || x.used < 0 || x.used > 10000)
          throw Error();
        run(
          "insert into QuotaSnapshots values(?,?,0,?,'manual')",
          x.k,
          Date.now(),
          x.used,
        );
        break;
      case "export":
        fs.writeFileSync(
          exportsDir + "/stats-" + Date.now() + ".json",
          JSON.stringify(store.packet(-1)),
          { flag: "wx" },
        );
        break;
      case "import": {
        const p = JSON.parse(await read("json"));
        if (
          scope === "unresolved" ||
          !(await auth(
            "آمار دستگاه " + p.device + " به حساب " + scope + " افزوده شود؟",
          ))
        )
          return;
        store.receive(p, p.device);
        break;
      }
      case "analytics": {
        if (scope === "unresolved") throw Error();
        const v = analytics(await read("csv"));
        run("insert into Analytics values(?,?)", Date.now(), JSON.stringify(v));
        break;
      }
      case "pair": {
        if (pairing?.role === "server" && x.role === "server") {
          if (!/^[a-f0-9-]{36}$/.test(x.peer) || pairing.peers[x.peer])
            throw Error();
          const token = randomBytes(32).toString("hex");
          const next = {
            ...pairing,
            peers: { ...pairing.peers, [x.peer]: token },
          };
          fs.writeFileSync(
            pair + ".tmp",
            safeStorage.encryptString(JSON.stringify(next)),
            { flag: "wx" },
          );
          fs.renameSync(pair + ".tmp", pair);
          pairing.peers[x.peer] = token;
          return token;
        }
        if (
          scope === "unresolved" ||
          fs.existsSync(pair) ||
          provider !== "خاموش" ||
          !safeStorage.isEncryptionAvailable()
        )
          throw Error();
        const cert = await read("crt");
        const c = { host: x.host, cert, role: x.role };
        if (x.role === "server") {
          if (!/^[a-f0-9-]{36}$/.test(x.peer)) throw Error();
          c.key = await read("key");
          c.peers = { [x.peer]: randomBytes(32).toString("hex") };
        } else {
          if (!/^[a-f0-9]{64}$/.test(x.token)) throw Error();
          c.token = x.token;
        }
        connect(c);
        fs.writeFileSync(pair, safeStorage.encryptString(JSON.stringify(c)), {
          flag: "wx",
        });
        return c.peers?.[x.peer];
      }
      case "calibrate": {
        const rows = JSON.parse(await read("json"));
        store.tx(() => {
          for (const r of rows) {
            const { model, train, clean, weight, actual } = r;
            if (
              !/^[a-z0-9?.-]{1,40}$/i.test(model) ||
              typeof train !== "boolean" ||
              typeof clean !== "boolean" ||
              !Number.isSafeInteger(weight) ||
              weight <= 0 ||
              !Number.isInteger(actual) ||
              actual < 0 ||
              actual > 10000
            )
              throw Error();
            run(
              "insert into Calibration values(?,?)",
              Date.now(),
              JSON.stringify({ model, train, clean, weight, actual }),
            );
          }
        });
        break;
      }
      case "check":
        return all("pragma integrity_check")[0].integrity_check;
      case "backup":
        run(
          "vacuum into ?",
          backups + "/" + scope + "-" + Date.now() + ".sqlite",
        );
        break;
      case "restore": {
        const source = await choose(false, "sqlite");
        const db = new DatabaseSync(source, { readOnly: true });
        try {
          if (
            db.prepare("pragma integrity_check").get().integrity_check !== "ok"
          )
            throw Error();
          const next = "restore-" + Date.now();
          db.prepare("vacuum into ?").run(path.join(data, next + ".sqlite"));
          const restored = new DatabaseSync(path.join(data, next + ".sqlite"));
          restored.prepare("update AccountScopes set scope=?").run(next);
          restored.close();
          return next;
        } finally {
          db.close();
        }
      }
      default:
        throw Error();
    }
    refresh = true;
    audit(cmd);
  }
  ipcMain.handle("qm", async (e, cmd, args) => {
    if (e.sender !== win.webContents) return;
    try {
      return { ok: true, value: await command(cmd, args) };
    } catch {
      return {
        ok: false,
        error: {
          begin:
            "پایش و خواندن سهمیهٔ رسمی تازه را فعال و پنجره را انتخاب کنید.",
          end: "بازه نامعتبر یا ناکافی است. تغییر سهمیه، یک مدل، حداقل دو دقیقه و نبود وقفه لازم است.",
          invite:
            "شناسهٔ دستگاه دوم و نشانی خصوصی این رایانه را بررسی کنید. پورت 9467 باید آزاد باشد.",
          join: "کد، شناسهٔ دستگاه و نام حساب گروه باید یکسان باشند.",
          poll: "ابتدا حساب مستقل انتخاب کنید. خواندن رسمی فقط روی یک دستگاه و از مسیر مجاز محلی ممکن است.",
          setup:
            "نام دستگاه، بودجه یا نقش معتبر نیست. پیش از تغییر نقش، اتصال قبلی را لغو کنید.",
          switch:
            "نام حساب باید ۱ تا ۴۸ نویسهٔ لاتین، عدد، خط تیره یا زیرخط باشد.",
        }[cmd],
      };
    }
  });
  win = new BrowserWindow({
    width: 1250,
    height: 840,
    minWidth: 820,
    minHeight: 580,
    backgroundColor: "#101624",
    icon: path.join(
      import.meta.dirname,
      "../assets/branding/quotamate-icon.ico",
    ),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((a, b, cb) => cb(false));
  tray = new Tray(
    nativeImage
      .createFromPath(
        path.join(import.meta.dirname, "../assets/branding/quotamate-tray.png"),
      )
      .resize({ width: 24, height: 24 }),
  );
  tray.setToolTip("QuotaMate");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "نمایش", click: () => win.show() },
      { label: "خروج", click: () => app.quit() },
    ]),
  );
  tray.on("click", () => win.show());
  app.on("before-quit", () => {
    quitting = true;
    for (const w of watchers) w.close();
    clearTimeout(reconcileTimer);
    clearTimeout(syncTimer);
    clearTimeout(pollTimer);
    server?.close();
    server?.closeAllConnections();
  });
  app.on("will-quit", () => {
    try {
      store.db.close();
    } catch {
      console.error("SQLite");
    }
  });
  win.on("close", (e) => {
    if (
      !quitting &&
      config.tray !== false &&
      (watch || server?.listening || remote || provider !== "خاموش")
    ) {
      e.preventDefault();
      win.hide();
    }
  });
  powerMonitor.on("suspend", () => {
    if (calibration) calibration.interrupted = true;
  });
  powerMonitor.on("resume", () => {
    void sync();
    if (provider !== "خاموش") void poll();
    if (watch && !busy) scan(null, false).catch(() => audit("resume-error"));
  });
  win.on("minimize", () => win.hide());
  app.on("second-instance", () => win.show());
  app.on("window-all-closed", () => app.quit());
  setInterval(async () => {
    store.touch(store.id);
    if (watch && !busy)
      try {
        await scan(null, false);
      } catch {
        watch = false;
        audit("scan-error");
      }
  }, 30000);
  const autoConnect = config.autoConnect !== false && providerAllowed() && scope !== "unresolved" && config.mode !== "remote";
  if ((config.resume && config.home === env.QM_SOURCE) || autoConnect) {
    config.home = env.QM_SOURCE;
    config.autoConnect = true;
    save();
    liveSince = Date.now();
    try {
      await scan(null, true);
      watch = true;
      watchFiles();
      void poll();
    } catch {
      audit("resume-error");
    }
  }
  await win.loadFile(path.join(import.meta.dirname, "../dist/index.html"));
}
boot().catch((err) => {
  console.error(err.name, err.code);
  app.exit(1);
});
