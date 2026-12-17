export function parse(raw: string) {
  if (raw.includes("\0")) throw Error("NUL tidak valid");
  const seen = new Set<string>();
  return raw.split(/\r?\n/).map((line, i) => {
    if (/^\s*(#|$)/.test(line))
      return { line, key: "", value: "", comment: "" };
    const m = line.match(
      /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*("(?:\\.|[^"\\])*"|'[^']*'|[^"'\r\n#]*?)\s*(#.*)?$/,
    );
    if (!m) throw Error("Format atau kutip salah di baris " + (i + 1));
    const [, key, value, comment = ""] = m;
    if (seen.has(key)) throw Error("Key ganda di baris " + (i + 1));
    seen.add(key);
    return { line, key, value, comment };
  });
}
export function values(raw: string) {
  return Object.fromEntries(
    parse(raw)
      .filter((r) => r.key)
      .map(({ key, value }) => [
        key,
        value.startsWith('"')
          ? (JSON.parse(value) as string)
          : value.startsWith("'")
            ? value.slice(1, -1)
            : value,
      ]),
  ) as Record<string, string>;
}
export function validate(raw: string, example: string) {
  const v = values(raw);
  for (const k of Object.keys(values(example)))
    if (!Object.hasOwn(v, k) || !v[k].trim())
      throw Error("Key wajib kosong: " + k);
  return v;
}
export function diff(before: string, after: string) {
  const a = values(before),
    b = values(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter(
      (k) => !Object.hasOwn(a, k) || !Object.hasOwn(b, k) || a[k] !== b[k],
    )
    .map((k) => ({
      key: k,
      status: !Object.hasOwn(a, k)
        ? "Ditambah"
        : !Object.hasOwn(b, k)
          ? "Dihapus"
          : "Berubah",
    }));
}
export function format(raw: string, type: string) {
  const v = values(raw);
  if (type === "json") return JSON.stringify(v, null, 2);
  if (type === "yaml")
    return (
      "environment:\n" +
      Object.entries(v)
        .map(
          ([k, x]) =>
            "  " +
            JSON.stringify(k) +
            ": " +
            JSON.stringify(x.replaceAll("$", () => "$$")),
        )
        .join("\n")
    );
  return raw;
}
