import { budget } from "./math.mjs";
const day = 86400000;
export function personal(official, estimate, limit) {
  const available = official == null ? null : 10000 - official;
  const p = estimate == null ? null : budget(limit, estimate);
  return {
    available,
    limit,
    estimate,
    p,
    residual: p && official != null ? official - estimate : null,
    limited: !!p && available != null && available < p.left,
    conflict: !!p && official != null && estimate > official,
  };
}
export function activity(events, id, start, end) {
  const rows = events.filter(
    (e) => e.t > start && e.t <= end && e.device === id,
  );
  const models = {},
    reasons = new Set();
  let total = 0,
    last = 0,
    broken = false;
  for (const e of rows) {
    if (!e.d || e.fork || e.from > e.t) {
      broken = true;
      continue;
    }
    if (!e.d[0]) continue;
    if (e.reasoning) reasons.add(e.reasoning);
    const weight = e.d[1] + e.d[3];
    if (!weight || e.m === "?") broken = true;
    models[e.m] = (models[e.m] ?? 0) + weight;
    total += e.d[0];
    last = e.t;
  }
  return { models, total, last, broken, reasons: [...reasons] };
}
export function period(list, events, id, train, maxGap) {
  const start = list[0],
    end = list.at(-1);
  if (
    !start ||
    !end ||
    end.t - start.t < 120000 ||
    end.t >= start.reset ||
    end.used - start.used < 100
  )
    throw Error();
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1],
      b = list[i];
    if (
      b.reset !== start.reset ||
      a.k !== b.k ||
      b.used < a.used ||
      b.t - a.t > maxGap ||
      b.t <= a.t
    )
      throw Error();
  }
  const a = activity(events, id, start.t, end.t);
  if (
    a.broken ||
    a.total <= 0 ||
    Object.keys(a.models).length !== 1 ||
    events.some((e) => e.t > start.t && e.t <= end.t && e.device !== id)
  )
    throw Error();
  const [model, weight] = Object.entries(a.models)[0];
  const changed = list.find(
    (s, i) => i && s.t >= a.last && s.used > list[i - 1].used,
  );
  if (!changed) throw Error();
  return {
    model,
    weight,
    train,
    clean: true,
    actual: end.used - start.used,
    start: start.t,
    end: end.t,
    k: start.k,
    delay: changed.t - a.last,
    first: start.used,
    last: end.used,
    tokens: a.total,
    settings: a.reasons,
  };
}
export function calculate(rows, weights) {
  let value = 0;
  for (const [model, weight] of Object.entries(weights)) {
    const training = rows.filter(
      (r) => r.train && r.model === model && r.clean,
    );
    if (training.length < 3 || !Number.isSafeInteger(weight)) return null;
    const den = training.reduce((n, r) => n + BigInt(r.weight), 0n);
    const num = training.reduce((n, r) => n + BigInt(r.actual), 0n);
    value += Number((num * BigInt(weight) + den / 2n) / den);
  }
  return value;
}
export function ranges(q, b, lo, hi) {
  if (
    ![q, b, lo, hi].every(Number.isSafeInteger) ||
    lo < 0 ||
    hi < lo ||
    hi > q
  )
    return null;
  return { local: [lo, hi], other: [q - hi, q - lo], left: [b - hi, b - lo] };
}
// Conditional envelope for recorded deltas, not an account identity claim.
// Include one reporting gap after activity. Combine overlaps before rounding.
export function infer(list, events, w, limit, gap) {
  const valid = events
    .filter((e) => e.d?.[0] > 0 && !e.fork && e.from < e.t)
    .sort((a, b) => a.from - b.from);
  const unknown = ranges(w.used, limit, 0, w.used);
  const result = {
    bounds: unknown,
    coverage: null,
    matched: 0,
    total: valid.length,
    profiles: [],
    point: null,
  };
  if (!valid.length || list.length < 2) return result;
  const spans = [];
  let covered = 0,
    allWeight = 0,
    ambiguous = false;
  const blocks = [];
  let anchor = 0;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1],
      b = list[i];
    if (b.t - a.t > gap || b.used < a.used) {
      anchor = i;
      continue;
    }
    if (b.t - list[anchor].t >= gap * 3) {
      blocks.push([list[anchor], b]);
      anchor = i;
    }
  }
  function lower(t) {
    let i = 0,
      j = list.length;
    while (i < j) {
      const m = (i + j) >> 1;
      if (list[m].t < t) i = m + 1;
      else j = m;
    }
    return i;
  }
  for (const e of valid) {
    const weight = e.d[1] + e.d[3];
    allWeight += weight;
    const left = lower(e.from + 1) - 1,
      right = lower(Math.min(e.t + gap, w.t));
    if (left < 0 || right >= list.length || right <= left) {
      ambiguous = true;
      continue;
    }
    const prev = spans.at(-1);
    if (prev && prev[1] >= left) {
      prev[0] = Math.min(prev[0], left);
      prev[1] = Math.max(prev[1], right);
    } else spans.push([left, right]);
    const i = lower(e.t);
    if (
      i > 0 &&
      i < list.length &&
      list[i].t - list[i - 1].t <= gap &&
      list[i].used >= list[i - 1].used
    ) {
      covered += weight;
      result.matched++;
    }
  }
  result.coverage = allWeight
    ? Math.floor((10000 * covered) / allWeight)
    : null;
  let upper = 0;
  for (const [a, b] of spans) {
    for (let i = a + 1; i <= b; i++)
      if (list[i].used < list[i - 1].used) ambiguous = true;
    upper += list[b].used - list[a].used + 100;
  }
  if (!ambiguous && covered && upper >= 0 && upper < w.used)
    result.bounds = ranges(w.used, limit, 0, upper);
  // Passive matched controls. Fit only isolated model/mix strata, without
  // requiring exclusive account use. Idle account drift remains external.
  const profile = (e) =>
    [
      e.m,
      e.reasoning ?? "?",
      e.speed ?? "?",
      Math.floor((4 * e.d[2]) / Math.max(1, e.d[1])),
      Math.floor((4 * e.d[3]) / e.d[0]),
    ].join("/");
  const median = (a) =>
    a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const controls = [],
    groups = new Map();
  for (const [a, b] of blocks) {
    const records = events.filter(
      (e) =>
        e.t > a.t - gap && (e.t <= b.t || (e.from < b.t && e.t <= b.t + gap)),
    );
    if (!records.length) {
      controls.push((b.used - a.used) / (b.t - a.t));
      continue;
    }
    if (
      records.some(
        (e) =>
          !e.d?.[0] || e.fork || e.m === "?" || e.from < a.t || e.t > b.t - gap,
      )
    )
      continue;
    const keys = new Set(records.map(profile));
    if (keys.size !== 1) continue;
    const weight = records.reduce((n, e) => n + e.d[1] + e.d[3], 0);
    if (!weight) continue;
    const key = profile(records[0]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ weight, dt: b.t - a.t, delta: b.used - a.used });
  }
  if (controls.length < 3) return result;
  const drift = median(controls);
  for (const [key, g] of groups) {
    if (g.length < 3) continue;
    const rates = g.map((r) => (r.delta - drift * r.dt) / r.weight);
    const slope = median(rates);
    if (
      slope <= 0 ||
      Math.min(...rates) <= 0 ||
      Math.max(...rates) > 2 * Math.min(...rates) ||
      g.some((r) => r.delta < 200)
    )
      continue;
    result.profiles.push({
      key,
      slope,
      n: g.length,
      controls: controls.length,
      drift,
    });
  }
  let predicted = 0;
  result.bySession = new Map();
  for (const e of valid) {
    const fit = result.profiles.find((r) => r.key === profile(e));
    if (!fit) return result;
    const amount = fit.slope * (e.d[1] + e.d[3]);
    predicted += amount;
    const key = e.s + "|" + e.m;
    result.bySession.set(key, (result.bySession.get(key) ?? 0) + amount);
  }
  if (
    !ambiguous &&
    result.coverage === 10000 &&
    predicted >= 1 &&
    Math.round(predicted) <= result.bounds.local[1]
  )
    result.point = Math.round(predicted);
  return result;
}
export function reconcile(store, events, w, config) {
  const minutes = Number(w.k.split("/").at(-1)),
    start = w.reset - minutes * 60000;
  const valid =
    Number.isSafeInteger(start) && minutes > 0 && start <= w.t && w.t < w.reset;
  const key = w.k + ":" + w.reset;
  const consent =
    config.confirmedHistory?.[key] ??
    Object.entries(config.confirmedHistory ?? {}).find(
      ([id]) =>
        id.startsWith(w.k + ":") &&
        Math.abs(Number(id.slice(w.k.length + 1)) - w.reset) <= 2000,
    )?.[1];
  const foreign = new Set(
    store
      .all(
        "select t from QuotaSnapshots where k=? and t between ? and ? and source='history' and abs(reset-?)>2000",
        w.k,
        start,
        w.t,
        w.reset,
      )
      .map((r) => r.t),
  );
  const approved =
    consent?.scope === store.scope &&
    consent?.device === store.id &&
    store.scope !== "unresolved"
      ? consent.until
      : 0;
  const origins = new Set(
    store
      .all("select event from Origins where device=?", store.id)
      .map((r) => r.event),
  );
  const candidates = valid
    ? events.filter(
        (e) =>
          !foreign.has(e.t) &&
          !foreign.has(e.from) &&
          e.t >= start &&
          e.t <= w.t &&
          (e.device === store.id || (!e.device && origins.has(e.id))),
      )
    : [];
  const local = candidates.filter(
    (e) => e.device === store.id || e.t <= approved,
  );
  const pending = candidates.filter((e) => !e.device && e.t > approved);
  const samples = store.all(
    "select * from QuotaSnapshots where k=? and abs(reset-?)<=2000 and t between ? and ? and source in ('history','official') and used between 0 and 10000 order by t,source asc",
    w.k,
    w.reset,
    start,
    w.t,
  );
  const live = new Set(
    local.filter((e) => e.device === store.id).map((e) => e.t),
  );
  const timeline = [
    ...new Map(
      samples
        .filter(
          (r) => r.source === "official" || r.t <= approved || live.has(r.t),
        )
        .map((r) => [r.t, r]),
    ).values(),
  ];
  const accepted = (e) => e.d && !e.fork && e.from >= start && e.from < e.t;
  function stats(items) {
    const groups = new Map(),
      sums = [0, 0, 0, 0],
      models = new Set();
    let count = 0;
    for (const e of items) {
      if (!accepted(e)) continue;
      count++;
      models.add(e.m);
      const key = e.s + "|" + e.m;
      const g = groups.get(key) ?? {
        t: e.t,
        last: e.t,
        m: e.m,
        session: e.s,
        reasoning: e.reasoning,
        speed: e.speed,
        source: e.device ? "پایش" : "تاریخچه",
        d: [0, 0, 0, 0, 0],
      };
      g.last = e.t;
      for (let i = 0; i < 4; i++) {
        g.d[i] += e.d[i];
        sums[i] += e.d[i];
      }
      g.d[4] += e.d[4] ?? 0;
      groups.set(key, g);
    }
    return {
      sums: count ? sums : null,
      count,
      models: [...models],
      sessions: new Set(items.map((e) => e.s)).size,
      last: items.at(-1)?.t,
      first: items[0]?.t,
      groups: [...groups.values()],
    };
  }
  return {
    key,
    start,
    valid,
    local,
    pending: stats(pending),
    confirmed: !!approved,
    timeline,
    observed: stats(local),
    history: samples.filter((r) => r.source === "history").length,
  };
}
export function localView(store, cache, config, notify, now = Date.now()) {
  const all = store
    .all("select body from LocalPeriods order by t")
    .map((r) => JSON.parse(r.body));
  const samples = all.filter((r) => r.end >= now - 30 * day);
  const views = {};
  for (const w of cache.windows) {
    const rows = samples.filter((r) => r.k === w.k);
    const limit =
      store.all("select blue from Budgets where k=?", w.k)[0]?.blue ??
      config.blue ??
      5000;

    const rec = reconcile(store, cache.events, w, config);
    const list = rec.timeline,
      start = list[0] ?? w,
      maxGap = (config.period * 3 + 5) * 1000;
    const act = activity(
      rec.local
        .filter((e) => e.from >= rec.start && e.from < e.t)
        .map((e) => ({ ...e, device: store.id })),
      store.id,
      rec.start - 1,
      w.t,
    );
    const broken = list.some(
      (r, i) =>
        i && (r.used < list[i - 1].used || r.t - list[i - 1].t > maxGap),
    );
    const stale = w.t < now - maxGap || now >= w.reset;
    const measured = rec.local.filter(
      (e) => e.from >= rec.start && e.from < e.t,
    );
    // Keep raw samples in the timeline. Ignore an isolated one-point dip
    // bracketed by equal readings inside one reporting gap only for inference.
    const series = list.filter(
      (r, i) =>
        !(
          i > 0 &&
          i + 1 < list.length &&
          list[i - 1].used === list[i + 1].used &&
          list[i - 1].used - r.used === 100 &&
          list[i + 1].t - list[i - 1].t <= maxGap
        ),
    );
    const inference = infer(series, measured, w, limit, maxGap);
    const trained =
      act.total &&
      !rec.pending.sessions &&
      !act.broken &&
      !list.some((r, i) => i && r.used < list[i - 1].used) &&
      !stale &&
      list.length >= 2
        ? calculate(rows, act.models)
        : null;
    const passive =
      !stale && !rec.pending.sessions && !act.broken ? inference.point : null;
    const estimate = trained ?? passive;
    const p = personal(w.used, estimate, limit);
    const bounds = rec.pending.sessions
      ? ranges(w.used, limit, 0, w.used)
      : (inference.bounds ?? ranges(w.used, limit, 0, w.used));
    if (!bounds) continue;
    const limitedRange = bounds.local[1] < w.used;
    if (estimate != null && estimate > bounds.local[1]) p.conflict = true;
    const method =
      trained !== null
        ? "آموزش تأییدشده"
        : passive !== null
          ? "مقایسه با دوره‌های بدون فعالیت محلی"
          : limitedRange
            ? "کران مشروط رخدادهای مشاهده‌شده"
            : "تفکیک ممکن نیست";
    const evaluations = rows
      .filter((r) => !r.train)
      .map((r) => {
        const predicted = calculate(
          rows.filter((x) => x.end <= r.start),
          { [r.model]: r.weight },
        );
        return predicted === null ? null : Math.abs(predicted - r.actual);
      })
      .filter((x) => x != null);
    const mae = evaluations.length
      ? evaluations.reduce((a, b) => a + b) / evaluations.length
      : null;
    const v = {
      ...p,
      method,
      ignoredDips: list.length - series.length,
      bounds,
      limitedRange,
      coverage: inference.coverage,
      profiles: inference.profiles,
      matched: inference.matched,
      totalEvents: inference.total,
      tokens: rec.observed.sums?.[0] ?? null,
      models: act.models,
      stale,
      start: rec.start,
      broken,
      training: rows.filter((r) => r.train).length,
      last: rows.at(-1)?.end,
      tests: evaluations.length,
      mae,
      confidence:
        estimate === null || p.conflict
          ? limitedRange
            ? "کران مشروط"
            : "شواهد ناکافی"
          : evaluations.length >= 3 && !start.used
            ? "متوسط"
            : "کم",
    };

    const reason =
      estimate !== null
        ? broken
          ? "بخشی از نمونه‌ها ناپیوسته‌اند."
          : ""
        : !rec.valid
          ? "مرز بازه معتبر نیست"
          : rec.pending.sessions
            ? "سوابق محلی هنوز به این دستگاه و حساب نسبت داده نشده‌اند"
            : !rec.local.length
              ? "در این بازه رخداد محلی منطبق یافت نشد"
              : !rec.observed.count
                ? "مبنای معتبر در بازه موجود نیست"
                : !act.total
                  ? "اختلاف شمارنده‌های مشاهده‌شده صفر است"
                  : act.broken
                    ? "مدل یا پیوستگی شمارنده نامشخص است"
                    : stale
                      ? "نمونه رسمی تازه لازم است"
                      : list.length < 2
                        ? "دو نمونه سازگار لازم است"
                        : broken
                          ? "بین نمونه‌های سهمیه وقفه یا کاهش وجود دارد"
                          : estimate === null
                            ? "هنوز دوره‌های همسان فعالیت و سکون برای تخمین خودکار کافی نیستند. پایش عادی را ادامه دهید. آموزش انحصاری اختیاری است."
                            : "";
    views[w.k] = {
      ...v,
      reason,
      key: rec.key,
      observed: rec.observed,
      pending: rec.pending,
      confirmed: rec.confirmed,
      history: rec.history,
      timeline: list,
      groups: rec.observed.groups.map((g) => ({
        ...g,
        estimate:
          trained === null
            ? passive === null
              ? null
              : Math.round(inference.bySession.get(g.session + "|" + g.m) ?? 0)
            : calculate(rows, { [g.m]: g.d[1] + g.d[3] }),
      })),
    };
    const evidence = {
      ...v,
      version: 5,
      t: w.t,
      reset: w.reset,
      official: w.used,
      trainingEnds: rows.filter((r) => r.train).map((r) => r.end),
    };
    const json = JSON.stringify(evidence);
    if (
      store.all(
        "select body from LocalEvidence where k=? and t=? order by rowid desc limit 1",
        w.k,
        w.t,
      )[0]?.body !== json
    )
      store.run(
        "insert into LocalEvidence values(?,?,?,?)",
        w.k,
        w.t,
        now,
        json,
      );
    if (config.alerts !== false && !p.conflict && p.p)
      for (const n of p.p.alerts) {
        if (config.thresholds && !config.thresholds.includes(n)) continue;
        if (
          store.run(
            "insert or ignore into Alerts values(?,?)",
            ["local", w.k, w.reset, n].join(":"),
            now,
          ).changes
        )
          notify(0, n);
      }
  }

  const periods = [];
  for (const r of store.all(
    "select * from QuotaSnapshots where source in ('official','history') and t<reset and used between 0 and 10000 order by t desc,source desc",
  )) {
    let p = periods.find(
      (p) => p.k === r.k && Math.abs(p.reset - r.reset) <= 2000,
    );
    if (!p) {
      p = { ...r, first: r.t, initial: r.used, n: 0 };
      periods.push(p);
    }
    if (p.n && p.first === r.t) continue;
    p.first = r.t;
    p.initial = r.used;
    p.n++;
  }
  return { views, periods, samples: all.slice(-80).reverse() };
}
