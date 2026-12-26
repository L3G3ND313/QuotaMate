// Read JSON structure without decoding arbitrary value strings into application objects.
const allowed = new Set(
  "timestamp type payload id source subagent forked_from_id model effort reasoning_effort info total_token_usage last_token_usage total_tokens input_tokens cached_input_tokens output_tokens reasoning_output_tokens rate_limits primary secondary used_percent usedPercent window_minutes window_duration_mins windowDurationMins resets_at resetsAt limit_id limitId".split(
    " ",
  ),
);
export function projectUsage(line: string) {
  let pos = 0;
  function space() {
    while (pos < line.length && /\s/.test(line[pos])) pos++;
  }
  function take(c: string) {
    space();
    if (line[pos] !== c) return false;
    pos++;
    return true;
  }
  function string(keep: boolean) {
    const start = pos;
    if (line[pos++] !== '"') throw Error();
    while (pos < line.length) {
      const c = line[pos++];
      if (c === '"')
        return keep && pos - start <= 160
          ? JSON.parse(line.slice(start, pos))
          : undefined;
      if (c === "\\") pos++;
    }
    throw Error();
  }
  function read(keep: boolean, depth: number): any {
    if (depth > 100) throw Error();
    space();
    if (line[pos] === '"') return string(keep);
    if (take("{")) {
      const x = keep ? Object.create(null) : null;
      if (!take("}")) {
        do {
          space();
          const key = string(keep);
          if (!take(":")) throw Error();
          const ok = keep && allowed.has(key);
          const v = read(ok, depth + 1);
          if (ok) x[key] = v;
        } while (take(","));
        if (!take("}")) throw Error();
      }
      return x;
    }
    if (take("[")) {
      if (!take("]")) {
        do {
          read(false, depth + 1);
        } while (take(","));
        if (!take("]")) throw Error();
      }
      return;
    }
    const start = pos;
    while (pos < line.length && !/[\s,\]}]/.test(line[pos])) pos++;
    if (start === pos || pos - start > 40) throw Error();
    return JSON.parse(line.slice(start, pos));
  }
  const obj = read(true, 0);
  space();
  if (pos !== line.length) throw Error();
  return obj;
}
