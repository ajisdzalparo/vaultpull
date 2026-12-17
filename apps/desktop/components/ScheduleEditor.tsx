import { useState } from "react";
import { CalendarClock, Plus, X } from "lucide-react";
import {
  schedule,
  type Schedule,
  type ScheduledJob,
  type Service,
} from "../../../packages/protocol";
import { nextRun } from "../../../packages/core/schedules";
import { language, t } from "../i18n";
import { Button, Field, FormPanel, Input, Select, StatusMessage } from "./base";
import "./schedule.css";
const locale = () => (language === "id" ? "id-ID" : "en-GB");
const stamp = (ms: number) =>
  new Date(ms).toLocaleString(locale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const weekday = (i: number) =>
  new Date(2024, 0, 7 + i).toLocaleDateString(locale(), { weekday: "short" });
function describe(rule: Schedule) {
  if (rule.kind === "interval")
    return (
      t("Setiap") +
      " " +
      rule.every +
      " " +
      t(rule.unit === "hours" ? "jam" : "menit")
    );
  return (
    (rule.kind === "daily"
      ? t("Setiap hari")
      : rule.days.map(weekday).join(", ")) +
    " · " +
    [...rule.times].sort().join(", ")
  );
}
export function ScheduleSummary({ job }: { job?: ScheduledJob }) {
  if (!job) return <p>{t("Jadwal nonaktif")}</p>;
  return (
    <div className="scheduleSummary">
      <CalendarClock size={16} />
      <div>
        {describe(job.rule)}
        <small>
          {job.status === "unverified"
            ? t("Jalankan Test SSH untuk mengaktifkan backup.")
            : t("Berikutnya") + " · " + stamp(job.nextAt)}
        </small>
        {job.status === "failed" && (
          <span className="failed">{t("Backup terjadwal terakhir gagal")}</span>
        )}
        {job.status === "running" && <span>{t("Berjalan")}</span>}
      </div>
    </div>
  );
}
export function ScheduleEditor({
  service,
  job,
  busy,
  save,
  close,
}: {
  service: Service;
  job?: ScheduledJob;
  busy: boolean;
  save: (rule: Schedule | null) => void;
  close: () => void;
}) {
  const initial = job?.rule;
  const [kind, setKind] = useState<Schedule["kind"] | "off">(
    initial?.kind ?? "daily",
  );
  const [times, setTimes] = useState(
    initial && initial.kind !== "interval" ? initial.times : ["02:00"],
  );
  const [days, setDays] = useState(
    initial?.kind === "weekly" ? initial.days : [1],
  );
  const [every, amount] = useState(
    initial?.kind === "interval" ? String(initial.every) : "6",
  );
  const [unit, units] = useState<"minutes" | "hours">(
    initial?.kind === "interval" ? initial.unit : "hours",
  );
  const [start, anchor] = useState(
    initial?.kind === "interval" ? initial.start : "00:00",
  );
  const parsed = schedule.safeParse(
    kind === "interval"
      ? { kind, every: Number(every), unit, start }
      : { kind, times, days },
  );
  return (
    <FormPanel
      className="scheduleEditor"
      onSubmit={(e) => {
        e.preventDefault();
        if (kind === "off") save(null);
        else if (parsed.success) save(parsed.data);
      }}
    >
      <h2>
        <CalendarClock />
        {t("Jadwal backup")}
      </h2>
      <p>
        {service.name} · {service.engine} · {service.target}
      </p>
      <Field>
        {t("Frekuensi")}
        <Select
          name="frequency"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="off">{t("Nonaktif")}</option>
          <option value="interval">{t("Interval")}</option>
          <option value="daily">{t("Harian")}</option>
          <option value="weekly">{t("Mingguan")}</option>
        </Select>
      </Field>
      {kind === "interval" ? (
        <>
          <div className="pair">
            <Field>
              {t("Setiap")}
              <Input
                type="number"
                required
                min={1}
                max={1440}
                value={every}
                onChange={(e) => amount(e.target.value)}
              />
            </Field>
            <Field>
              {t("Satuan")}
              <Select
                value={unit}
                onChange={(e) => units(e.target.value as typeof unit)}
              >
                <option value="minutes">{t("menit")}</option>
                <option value="hours">{t("jam")}</option>
              </Select>
            </Field>
          </div>
          <Field>
            {t("Jam acuan")}
            <Input
              type="time"
              required
              value={start}
              onChange={(e) => anchor(e.target.value)}
            />
          </Field>
        </>
      ) : (
        kind !== "off" && (
          <>
            {kind === "weekly" && (
              <div className="weekdays">
                {[1, 2, 3, 4, 5, 6, 0].map((i) => (
                  <Button
                    key={i}
                    aria-pressed={days.includes(i)}
                    onClick={() =>
                      setDays(
                        days.includes(i)
                          ? days.filter((d) => i !== d)
                          : [...days, i],
                      )
                    }
                  >
                    {weekday(i)}
                  </Button>
                ))}
              </div>
            )}
            <div>{t("Jam backup")}</div>
            {times.map((time, index) => (
              <div className="row" key={index}>
                <Input
                  aria-label={t("Jam backup") + " " + (index + 1)}
                  required
                  type="time"
                  value={time}
                  onChange={(e) =>
                    setTimes(
                      times.map((v, j) => (index === j ? e.target.value : v)),
                    )
                  }
                />
                {times.length > 1 && (
                  <Button
                    aria-label={t("Hapus")}
                    onClick={() =>
                      setTimes(times.filter((_, j) => j !== index))
                    }
                  >
                    <X />
                  </Button>
                )}
              </div>
            ))}
            <Button
              disabled={times.length >= 24}
              onClick={() => setTimes([...times, ""])}
            >
              <Plus />
              {t("Tambah jam")}
            </Button>
          </>
        )
      )}
      {kind !== "off" &&
        (parsed.success ? (
          <div className="schedulePreview">
            <strong>
              {t("Berikutnya")} · {stamp(nextRun(parsed.data, Date.now()))}
            </strong>
            <small>
              {Intl.DateTimeFormat().resolvedOptions().timeZone} ·{" "}
              {t("Waktu lokal perangkat")}
            </small>
          </div>
        ) : (
          <StatusMessage>
            {kind === "interval"
              ? t("Masukkan interval 1–1440 dan jam acuan.")
              : t("Pilih hari dan isi semua jam tanpa duplikat.")}
          </StatusMessage>
        ))}
      <p>
        {kind === "off"
          ? t("Backup otomatis akan dihentikan untuk service ini.")
          : t(
              "Biarkan VaultPull terbuka atau diminimalkan. Saat vault dikunci, jadwal tertunda dijalankan sekali setelah dibuka kembali.",
            )}
      </p>
      <footer>
        <Button onClick={close}>{t("Batal")}</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={busy || (kind !== "off" && !parsed.success)}
        >
          {t("Simpan jadwal")}
        </Button>
      </footer>
    </FormPanel>
  );
}
