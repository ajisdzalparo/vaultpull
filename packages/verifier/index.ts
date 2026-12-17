export function anomalies(size: number, history: number[], header = true) {
  const flags: string[] = [];
  if (!header) flags.push("header");
  if (size <= 0) flags.push("empty");
  if (
    history.length &&
    size < (history.reduce((a, b) => a + b, 0) / history.length) * 0.3
  )
    flags.push("size");
  return flags;
}
export { verify } from "../core/archive";
