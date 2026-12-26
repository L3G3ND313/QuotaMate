export function interval(a, b, events, devices, coverage = 0, maxGap = 180000) {
  const result = {
    start: a.t,
    t: b.t,
    reset: b.reset,
    k: b.k,
    version: 2,
    calculated: Date.now(),
    coverage,
    weights: {},
    ids: [],
    shares: {},
    unknown: 0,
    change: null,
    confidence: "نامعلوم",
  };
  if (a.k !== b.k || a.reset !== b.reset || b.t >= a.reset || a.t >= b.t)
    return {
      ...result,
      reason: b.t >= a.reset ? "بازنشانی" : "مرز تغییر کرده",
    };
  if (b.used < a.used) return { ...result, reason: "کاهش غیرمنتظره" };
  result.change = result.unknown = b.used - a.used;
  if (b.t - a.t > maxGap) return { ...result, reason: "فاصلهٔ زیاد" };
  if (devices.some((d) => d.seen < b.t - maxGap))
    return { ...result, reason: "گردآورنده غایب" };
  let sum = 0;
  for (const e of events) {
    if (e.t <= a.t || e.t > b.t) continue;
    if (!e.d) return { ...result, reason: "مبنای ناقص" };
    if (!e.d[0]) continue;
    if (
      !e.device ||
      e.fork ||
      e.from < a.t - maxGap ||
      !devices.some((d) => d.id === e.device)
    )
      return { ...result, reason: "شواهد ناکافی" };
    const w = e.d[1] + e.d[3];
    sum += w;
    result.weights[e.device] = (result.weights[e.device] || 0) + w;
    result.ids.push(e.id);
  }
  if (!sum || !coverage || coverage > 10000 || coverage < 0)
    return { ...result, reason: "پوشش تأیید نشده" };
  for (const [id, w] of Object.entries(result.weights)) {
    const v = Number(
      (BigInt(result.change) * BigInt(coverage) * BigInt(w)) /
        (10000n * BigInt(sum)),
    );
    result.shares[id] = v;
    result.unknown -= v;
  }
  result.confidence = coverage >= 9000 ? "متوسط" : "کم";
  return result;
}
export function budget(limit, used) {
  if (!Number.isInteger(limit) || limit <= 0 || limit >= 10000) throw Error();
  const utilization = Math.floor((used * 10000) / limit);
  return {
    limit,
    used,
    left: limit - used,
    over: Math.max(0, used - limit),
    utilization,
    alerts: [50, 70, 85, 95, 100, 101].filter((n) =>
      n === 101 ? used > limit : utilization >= n * 100,
    ),
  };
}
export function calibrate(rows) {
  const groups = [...new Set(rows.map((r) => r.model))];
  return groups.map((model) => {
    const subset = rows.filter((r) => r.model === model);
    const train = subset.filter((r) => r.train && r.clean && r.weight > 0);
    const test = subset.filter((r) => !r.train && r.clean);
    const rate =
      train.reduce((s, r) => s + r.actual, 0) /
      train.reduce((s, r) => s + r.weight, 0);
    const errors = test.map((r) => Math.round(rate * r.weight) - r.actual);
    return {
      model,
      train: train.length,
      test: test.length,
      rate,
      mae: errors.reduce((s, x) => s + Math.abs(x), 0) / test.length,
      bias: errors.reduce((s, x) => s + x, 0) / test.length,
    };
  });
}
export function dashboard(store, coverage, maxGap, notify) {
  const events = store.events(),
    devices = store.all("select * from Devices"),
    windows = [],
    details = [];
  const seen = Map.groupBy(
    store.all("select * from Presence order by t"),
    (r) => r.id,
  );
  const groups = Map.groupBy(
    store.all(
      "select * from QuotaSnapshots where source='official' order by t",
    ),
    (s) => s.k,
  );
  store.tx(() => {
    for (const [k, list] of groups) {
      const b = list.at(-1),
        used = [0, 0];
      let attributed = 0;
      let cursor = 0;
      for (let i = 1; i < list.length; i++) {
        if (list[i].used < list[i - 1].used && list[i].reset === b.reset) {
          used.fill(0);
          attributed = 0;
        }
        const lo = cursor;
        while (cursor < events.length && events[cursor].t <= list[i].t)
          cursor++;
        const current = list[i];
        const result = interval(
          list[i - 1],
          current,
          events.slice(lo, cursor),
          devices.map((d) => {
            const times = seen.get(d.id) || [];
            let lo = 0,
              hi = times.length;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              if (times[mid].t <= current.t + 30000) lo = mid + 1;
              else hi = mid;
            }
            return { ...d, seen: times[lo - 1]?.t ?? 0 };
          }),
          coverage,
          maxGap,
        );
        store.run(
          "insert or replace into Attributions values(?,?,?)",
          k,
          current.t,
          JSON.stringify(result),
        );
        details.push(result);
        if (current.reset !== b.reset) continue;
        for (const [id, v] of Object.entries(result.shares)) {
          const owner = devices.find((d) => d.id === id)?.owner;
          if (owner === 0 || owner === 1) {
            used[owner] += v;
            attributed += v;
          }
        }
      }
      const blue =
        store.all("select blue from Budgets where k=?", k)[0]?.blue ??
        store.all("select blue from Budgets where k=\u0027*\u0027")[0]?.blue ??
        5000;
      const people = [budget(blue, used[0]), budget(10000 - blue, used[1])];
      if (notify && b.reset > Date.now())
        people.forEach((p, i) => {
          for (const n of p.alerts) {
            if (
              store.run(
                "insert or ignore into Alerts values(?,?)",
                [k, b.reset, i, n].join(":"),
                Date.now(),
              ).changes
            )
              notify(i, n);
          }
        });
      const start = list.find((s) => s.reset === b.reset);
      const eta =
        b.used > start.used && b.t - start.t >= 300000
          ? b.t +
            (Math.max(0, 10000 - b.used) * (b.t - start.t)) /
              (b.used - start.used)
          : null;
      windows.push({
        ...b,
        people,
        unknown: b.used - attributed,
        eta: eta && eta < b.reset ? eta : null,
      });
    }
  });
  return { windows, details: details.reverse().slice(0, 100), events, devices };
}
