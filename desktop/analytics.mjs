// Workspace Analytics User report. Ignore identity columns, including quoted CSV.
export function analytics(csv) {
  let header = [],
    rows = [],
    col = 0,
    field = "",
    quoted = false,
    started = false;
  const wanted = [
    "messages",
    "tool_messages",
    "gpt_messages",
    "project_messages",
  ];
  let record = {};
  for (const ch of csv.replace(/^\uFEFF/, "").trimEnd() + "\n") {
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && ch === "\r") continue;
    if (!quoted && (ch === "," || ch === "\n")) {
      if (!started) header.push(field);
      else if (wanted.includes(header[col])) {
        if (!/^\d{1,12}$/.test(field)) throw Error();
        record[header[col]] = Number(field);
      }
      field = "";
      col++;
      if (ch === "\n") {
        if (started) {
          if (col !== header.length || !("messages" in record)) throw Error();
          rows.push(record);
          record = {};
        }
        started = true;
        col = 0;
      }
    } else if (!started || wanted.includes(header[col])) field += ch;
  }
  if (quoted || rows.length !== 1 || new Set(header).size !== header.length)
    throw Error();
  return rows[0];
}
