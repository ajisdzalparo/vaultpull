import type Database from "better-sqlite3";
import { schedule, type Schedule, type ScheduledJob } from "../protocol";

function atTime(now: number, day: number, time: string) {
  const d = new Date(now);
  const [hour, minute] = time.split(":").map(Number);
  d.setDate(d.getDate() + day);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}
export function nextRun(
  rule: Schedule,
  now: number,
  previous?: number,
): number {
  if (rule.kind === "interval") {
    const period = rule.every * (rule.unit === "hours" ? 3600000 : 60000);
    const anchor = previous ?? atTime(now, 0, rule.start);
    return anchor > now
      ? anchor
      : anchor + (Math.floor((now - anchor) / period) + 1) * period;
  }
  const times = [...rule.times].sort();
  for (let day = 0; day <= 7; day++) {
    for (const time of times) {
      const at = atTime(now, day, time);
      if (
        at > now &&
        (rule.kind === "daily" || rule.days.includes(new Date(at).getDay()))
      )
        return at;
    }
  }
  throw Error("Invalid schedule");
}
export class Schedules {
  constructor(private db: Database.Database) {
    db.exec(
      "CREATE TABLE IF NOT EXISTS schedules(serviceId TEXT PRIMARY KEY REFERENCES services(id) ON DELETE CASCADE, rule TEXT NOT NULL, nextAt INTEGER NOT NULL,status TEXT NOT NULL)",
    );
  }
  list(due = Number.MAX_SAFE_INTEGER): ScheduledJob[] {
    const rows = this.db
      .prepare("SELECT * FROM schedules WHERE nextAt<=? ORDER BY nextAt")
      .all(due) as (Omit<ScheduledJob, "rule"> & { rule: string })[];
    return rows.map((r) => ({
      ...r,
      rule: schedule.parse(JSON.parse(r.rule)),
    }));
  }
  save(id: string, input: Schedule | null, now = Date.now()) {
    if (!input) {
      this.db.prepare("DELETE FROM schedules WHERE serviceId=?").run(id);
      return;
    }
    const rule = schedule.parse(input);
    this.db
      .prepare(
        "INSERT INTO schedules VALUES(?,?,?,'ready') ON CONFLICT(serviceId) DO UPDATE SET rule=excluded.rule,nextAt=excluded.nextAt,status='ready'",
      )
      .run(id, JSON.stringify(rule), nextRun(rule, now));
  }
  recover() {
    this.db
      .prepare("UPDATE schedules SET status='failed' WHERE status='running'")
      .run();
  }
  async tick(
    now: number,
    busy: Set<string>,
    start: (id: string) => Promise<unknown>,
    notify: () => void,
  ) {
    for (const job of this.list(now)) {
      const row = this.db
        .prepare(
          "SELECT s.profileId,p.pin FROM services s JOIN profiles p ON s.profileId=p.id WHERE s.id=?",
        )
        .get(job.serviceId) as
        { profileId: string; pin: string | null } | undefined;
      if (!row || busy.has(row.profileId)) continue;
      if (!row.pin) {
        if (job.status !== "unverified") {
          this.db
            .prepare(
              "UPDATE schedules SET status='unverified' WHERE serviceId=?",
            )
            .run(job.serviceId);
          notify();
        }
        continue;
      }
      const next = nextRun(job.rule, now, job.nextAt);
      if (
        !this.db
          .prepare(
            "UPDATE schedules SET status='running',nextAt=? WHERE serviceId=? AND nextAt=? AND status!='running'",
          )
          .run(next, job.serviceId, job.nextAt).changes
      )
        continue;
      const finish = (status: string) => {
        this.db
          .prepare(
            "UPDATE schedules SET status=? WHERE serviceId=? AND nextAt=? AND status='running'",
          )
          .run(status, job.serviceId, next);
        notify();
      };
      // start acquires the same synchronous per-profile lock as manual jobs.
      try {
        const task = start(job.serviceId);
        void task.then(
          () => finish("success"),
          () => finish("failed"),
        );
      } catch {
        finish("failed");
      }
      notify();
    }
  }
}
