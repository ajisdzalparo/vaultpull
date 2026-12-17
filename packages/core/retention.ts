import type { Run } from "../protocol";
export function retain(
  runs: Run[],
  policy: {
    hour: number;
    day: number;
    week: number;
    month: number;
    year: number;
  },
) {
  const keep = new Set<string>();
  for (const id of new Set(runs.map((r) => r.serviceId))) {
    const rows = runs
      .filter((r) => r.serviceId === id && r.status === "success" && r.hash)
      .sort((a, b) => b.created.localeCompare(a.created));
    rows.slice(0, 3).forEach((r) => keep.add(r.id));
    for (const period of Object.keys(policy) as (keyof typeof policy)[]) {
      const buckets = new Set<string>();
      for (const r of rows) {
        if (buckets.size >= policy[period]) break;
        const d = new Date(r.created.replace(" ", "T") + "Z");
        if (period === "week")
          d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        const bucket = d
          .toISOString()
          .slice(0, { hour: 13, day: 10, week: 10, month: 7, year: 4 }[period]);
        if (!buckets.has(bucket)) {
          keep.add(r.id);
          buckets.add(bucket);
        }
      }
    }
  }
  return keep;
}
