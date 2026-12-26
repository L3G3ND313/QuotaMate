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
export function reconcile(store, events, w, config) {
  const minutes = Number(w.k.split("/").at(-1)),
    start = w.reset - minutes * 60000;
  const valid =
    Number.isSafeInteger(start) && minutes > 0 && start <= w.t && w.t < w.reset;
  const key = w.k + ":" + w.reset;
  const consent = config.confirmedHistory?.[key];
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
    "select * from QuotaSnapshots where k=? and reset=? and t between ? and ? and source in ('history','official') and used between 0 and 10000 order by t,source asc",
    w.k,
    w.reset,
    start,
    w.t,
  );
  const timeline = [
    ...new Map(
      samples
        .filter((r) => r.source === "official" || r.t <= approved)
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
        d: [0, 0, 0, 0],
      };
      g.last = e.t;
      for (let i = 0; i < 4; i++) {
        g.d[i] += e.d[i];
        sums[i] += e.d[i];
      }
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
    const estimate =
      act.total &&
      !rec.pending.sessions &&
      !act.broken &&
      !broken &&
      !stale &&
      list.length >= 2
        ? calculate(rows, act.models)
        : null;
    const p = personal(w.used, estimate, limit);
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
          ? "شواهد ناکافی"
          : evaluations.length >= 3 && !start.used
            ? "متوسط"
            : "کم",
    };

    const reason = !rec.valid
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
                        ? "برای هر مدل سه دوره آموزشی معتبر در ۳۰ روز لازم است. هنگام کار عادی تک‌مدلی و انحصاری در سنجش دقت آموزش را شروع کنید و پس از دو دقیقه و تغییر یک واحد درصد پایان دهید."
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
          estimate === null
            ? null
            : calculate(rows, { [g.m]: g.d[1] + g.d[3] }),
      })),
    };
    const evidence = {
      ...v,
      version: 4,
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
  return { views, samples: all.slice(-80).reverse() };
}
