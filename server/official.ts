import { AppServerClient } from "./codex/AppServerClient.js";
import { normalizeRateLimits } from "./codex/normalize.js";
export function windows(raw: any) {
  const by = raw?.rateLimitsByLimitId;
  return Object.entries(
    by && Object.keys(by).length ? by : { default: raw?.rateLimits ?? raw },
  ).flatMap(([key, v]: [string, any]) => {
    const id = v?.limitId ?? v?.limit_id ?? key;
    if (typeof id !== "string" || !/^[a-z0-9._-]{1,70}$/i.test(id)) return [];
    const balance = String(v?.credits?.balance ?? "");
    const adjusted = { ...v };
    for (const key of ["primary", "secondary"])
      if (v?.[key]?.window_minutes)
        adjusted[key] = {
          ...v[key],
          windowDurationMins: v[key].window_minutes,
        };
    return normalizeRateLimits(adjusted)
      .filter(
        (w) =>
          Number.isSafeInteger(w.resetsAt) &&
          w.windowDurationMins > 0 &&
          Number.isSafeInteger(Math.round(w.usedPercent * 100)),
      )
      .map((w) => ({
        k: id + "/" + w.windowDurationMins,
        reset: w.resetsAt! < 1e12 ? w.resetsAt! * 1000 : w.resetsAt!,
        used: Math.round(w.usedPercent * 100),
        minutes: w.windowDurationMins,
        credit: /^-?\d{1,15}(\.\d{1,12})?$/.test(balance) ? balance : null,
      }));
  });
}
export async function official(client = new AppServerClient()) {
  try {
    await client.start();
    const raw = await client.request("account/rateLimits/read", {});
    const rows = windows(raw);
    if (!rows.length) throw Error();
    return rows;
  } finally {
    client.stop();
  }
}
