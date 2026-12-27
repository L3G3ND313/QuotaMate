import fs from "node:fs";
import path from "node:path";
import { listFilesRecursive } from "../dist-server/sessionScan.js";
export async function discover(homes) {
  const result = [];
  for (const home of new Set(homes.filter(Boolean))) {
    for (const name of ["sessions", "archived_sessions"]) {
      const folder = path.join(home, name);
      if (
        !/^[a-z]:\\/i.test(folder) ||
        !fs.existsSync(folder) ||
        fs.lstatSync(folder).isSymbolicLink()
      )
        continue;
      const files = await listFilesRecursive(folder, (_, n) =>
        /\.jsonl$/i.test(n),
      );
      result.push({ folder, name, count: files.length, files });
    }
  }
  return result;
}
export function summary(events, zone = "Asia/Tehran") {
  const sums = [0, 0, 0, 0, 0],
    months = {},
    gaps = [],
    models = {},
    days = {},
    weeks = {};
  const sessions = new Set(),
    breakdown = new Map();
  let previous = 0,
    broken = 0,
    baseline = 0;
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
  for (const e of events) {
    if (previous && e.t - previous > 86400000) gaps.push([previous, e.t]);
    previous = e.t;
    if (!e.d) {
      if (sessions.has(e.s)) broken++;
      else baseline += e.a[0];
    }
    sessions.add(e.s);
    if (!e.d) continue;
    e.d.forEach((v, i) => (sums[i] += v));
    const key = [e.s, e.m, e.reasoning, e.speed, e.device].join("|");
    const row = breakdown.get(key) ?? {
      id: e.s,
      m: e.m,
      reasoning: e.reasoning,
      speed: e.speed,
      source: e.device ? "پایش دستگاه" : "تاریخچه بدون انتساب قطعی",
      t: e.t,
      d: [0, 0, 0, 0, 0],
    };
    row.last = e.t;
    e.d.forEach((v, i) => (row.d[i] += v));
    breakdown.set(key, row);
    const day = fmt.format(e.t),
      d = new Date(day);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7));
    for (const [target, key] of [
      [months, day.slice(0, 7)],
      [models, e.m],
      [days, day],
      [weeks, d.toISOString().slice(0, 10)],
    ])
      target[key] = (target[key] || 0) + e.d[0];
  }
  return {
    breakdown: [...breakdown.values()],
    first: events[0]?.t,
    end: previous,
    sessions: sessions.size,
    sums,
    baseline,
    broken,
    months,
    models,
    days,
    weeks,
    gaps,
  };
}
export function selectPeriod(
  events,
  series,
  options = {},
  zone = "Asia/Tehran",
  today = Date.now(),
) {
  const { mode = "all", start, end, key } = options;
  if (mode === "all") return { events };
  if (mode === "current" || mode === "previous") {
    const filtered = series.filter((s) => s.k === key && s.reset > 0);
    const resets = [...new Set(filtered.map((s) => s.reset))].sort(
      (a, b) => b - a,
    );
    const right = resets[mode === "current" ? 0 : 1];
    const minutes = Number(key?.split("/").at(-1));
    if (!right || !minutes) return { events: [] };
    return {
      events: events.filter(
        (e) => e.t >= right - minutes * 60000 && e.t < right,
      ),
    };
  }
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
  const ordinal = (t) => Date.parse(fmt.format(t)) / 86400000;
  let right = ordinal(today) - (mode === "yesterday" ? 1 : 0);
  let left = right - (mode === "7" ? 6 : mode === "30" ? 29 : 0);
  if (mode === "custom") {
    left = Date.parse(start) / 86400000;
    right = Date.parse(end) / 86400000;
  }
  if (!Number.isFinite(left + right) || right < left) return { events: [] };
  const previous = left - (right - left + 1);
  let prev = 0,
    count = 0;
  const result = events.filter((e) => {
    const d = ordinal(e.t);
    if (d >= previous && d < left && e.d) {
      prev += e.d[0];
      count++;
    }
    return d >= left && d <= right;
  });
  return {
    events: result,
    previous: count && result.some((e) => e.d) ? prev : null,
  };
}
