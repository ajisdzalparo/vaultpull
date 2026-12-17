import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { schedule } from "../../packages/protocol";
import { nextRun } from "../../packages/core/schedules";
import { Store } from "../../packages/core/store";
const monday = (hour: number, minute = 0, day = 1) =>
  new Date(2024, 0, day, hour, minute).getTime();
test("daily and weekly take the next local slot, not the previous one", () => {
  const rule = { kind: "daily", times: ["20:30", "02:00"] } as const;
  assert.equal(
    nextRun({ ...rule, times: [...rule.times] }, monday(2)),
    monday(20, 30),
  );
  assert.equal(
    nextRun({ kind: "daily", times: ["02:00"] }, monday(23)),
    monday(2, 0, 2),
  );
  assert.equal(
    nextRun({ kind: "weekly", days: [1], times: ["02:00"] }, monday(2)),
    monday(2, 0, 8),
  );
  assert(
    !schedule.safeParse({ kind: "weekly", days: [], times: ["02:00"] }).success,
  );
  assert(!schedule.safeParse({ kind: "daily", times: ["25:00"] }).success);
  assert(
    !schedule.safeParse({ kind: "daily", times: ["02:00", "02:00"] }).success,
  );
});
test("interval keeps phase across restarts", () => {
  const rule = {
    kind: "interval",
    unit: "minutes",
    every: 45,
    start: "01:00",
  } as const;
  assert.equal(nextRun(rule, monday(1, 46)), monday(2, 30));
  assert.equal(
    nextRun({ ...rule, unit: "hours", every: 6 }, monday(20), monday(1)),
    monday(1, 0, 2),
  );
});
test("defer busy or unpinned hosts, coalesce missed slots, stop when disabled", async () => {
  const store = new Store(":memory:"),
    jobs = store.schedules;
  const id = randomUUID(),
    profileId = randomUUID();
  store.profile({
    id: profileId,
    name: "local",
    host: "localhost",
    port: 22,
    user: "test",
    keyPath: "",
    provider: "",
  });
  store.service({
    id,
    profileId,
    name: "fixture",
    mode: "bare",
    engine: "folder",
    target: "/tmp/test",
    container: "",
    dbUser: "test",
  });
  jobs.save(id, { kind: "daily", times: ["01:00", "03:00"] }, monday(0));
  let count = 0;
  const busy = new Set<string>();
  const tick = () =>
    jobs.tick(
      monday(6),
      busy,
      async () => {
        count++;
      },
      () => {},
    );
  await tick();
  assert.equal(jobs.list()[0].status, "unverified");
  store.db.prepare("UPDATE profiles SET pin='sample'").run();
  busy.add(profileId);
  await tick();
  assert.equal(count, 0);
  busy.clear();
  await tick();
  await tick();
  assert.equal(count, 1);
  assert.equal(jobs.list()[0].nextAt, monday(1, 0, 2));
  assert.equal(jobs.list()[0].status, "success");
  jobs.save(id, null);
  assert.equal(jobs.list().length, 0);
  store.db.close();
});
