import { projectUsage } from "./projectUsage.js";
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { feedFile, listFilesRecursive } from "./sessionScan.js";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const vector = (v: any): number[] | null => {
  if (!v) return null;
  const a = [
    v.total_tokens,
    v.input_tokens ?? 0,
    v.cached_input_tokens ?? 0,
    v.output_tokens ?? 0,
    v.reasoning_output_tokens ?? 0,
  ];
  return a.every((n) => Number.isSafeInteger(n) && n >= 0) &&
    a[2] <= a[1] &&
    a[4] <= a[3]
    ? a
    : null;
};
export type Observation = {
  t: number;
  s: string;
  m: string;
  a: number[];
  last: number[] | null;
  sub: boolean;
  fork: boolean;
  reasoning?: string;
  speed?: string;
};
export function delta(a: number[], b: number[]) {
  const d = b.map((x, i) => x - a[i]);
  return d.some((x) => x < 0) || d[2] > d[1] || d[4] > d[3] ? null : d;
}
export const modelPattern = /^(?:gpt-[0-9]|o[1-9]|codex)[a-z0-9.-]{0,40}$/;
export async function recover(
  root: string,
  save: (e: Observation) => boolean,
  sample: (t: number, v: unknown) => void,
  cursors = new Map<string, any>(),
  snapshot?: Map<string, number>,
  control?: {
    batch?: (fn: () => void) => void;
    stop: () => boolean;
    progress: (done: number, total: number) => void;
  },
) {
  const files = snapshot
    ? [...snapshot.keys()]
    : await listFilesRecursive(root, (_, n) => /\.jsonl$/i.test(n));
  const r = {
    files: files.length,
    processed: 0,
    invalid: 0,
    partial: 0,
    valid: 0,
    duplicates: 0,
    unsupported: 0,
    first: 0,
    end: 0,
    samples: 0,
    baseline: 0,
    tokens: 0,
    gaps: 0,
  };
  for (const file of files) {
    control?.progress(r.processed, files.length);
    if (control?.stop()) break;
    try {
      const size = snapshot?.get(file) ?? statSync(file).size;
      if (!size) {
        r.processed++;
        continue;
      }
      let state = cursors.get(file);
      if (!state || size < state.offset)
        state = { offset: 0, s: "", m: "?", fork: false, sub: false };
      let complete = true;
      const result = await feedFile(
        file,
        state.offset,
        {
          identity: () => "",
          finish: async () => ({ parts: null }),
          snapshot() {
            complete = false;
            return null;
          },
          feed(line) {
            if (control?.stop()) throw Error("cancel");
            if (!complete) {
              r.partial++;
              return;
            }
            if (!/^\s*\{/.test(line)) {
              r.invalid++;
              return;
            }
            if (!/"(?:session_meta|turn_context|token_count)"/.test(line)) {
              if (!line.trimEnd().endsWith("}")) r.invalid++;
              return;
            }
            let x;
            try {
              x = projectUsage(line);
            } catch {
              r.invalid++;
              return;
            }
            const p = x?.payload;
            if (x?.type === "session_meta" && typeof p?.id === "string") {
              if (state.s && state.fork) return;
              const segment = file.match(
                /([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$/i,
              )?.[1];
              state.s = hash(segment ?? p.id);
              state.sub = !!p.source?.subagent;
              state.fork = !!p.forked_from_id;
              state.prev = null;
              return;
            }
            if (x?.type === "turn_context") {
              state.speed = p?.service_tier ?? p?.speed;
              state.reasoning = p?.effort ?? p?.reasoning_effort;
              state.m =
                typeof p?.model === "string" && modelPattern.test(p.model)
                  ? p.model
                  : "?";
              return;
            }
            if (x?.type !== "event_msg" || p?.type !== "token_count") return;
            const t = Date.parse(x.timestamp);
            if (!Number.isFinite(t) || t > Date.now() + 300000) {
              r.invalid++;
              return;
            }
            if (p.rate_limits) {
              sample(t, p.rate_limits);
              r.samples++;
            }
            const a = vector(p.info?.total_token_usage);
            if (!a || !state.s) {
              r.unsupported++;
              return;
            }
            r.valid++;
            r.first = Math.min(r.first || t, t);
            r.end = Math.max(r.end, t);
            const added = save({
              t,
              s: state.s,
              m: state.m,
              a,
              last: vector(p.info.last_token_usage),
              sub: state.sub,
              fork: state.fork,
              reasoning: state.reasoning,
              ...(["fast", "standard", "priority", "default", "flex"].includes(
                state.speed,
              )
                ? { speed: state.speed }
                : {}),
            });
            if (!added) r.duplicates++;
            else if (!state.prev) r.baseline += a[0];
            else {
              const d = delta(state.prev, a);
              if (d) r.tokens += d[0];
              else r.gaps++;
            }
            state.prev = a;
          },
        },
        size - 1,
        control?.batch,
      );
      state.offset = result.offset;
      cursors.set(file, state);
      r.processed++;
    } catch {
      cursors.delete(file);
      if (control?.stop()) break;
      r.invalid++;
    }
  }
  return r;
}
