import { Button, Select, Panel, Toolbar, StatCard } from "./components/base";
import { t, language } from "./i18n";
import { useEffect, useState } from "react";
import {
  Activity,
  CalendarClock,
  Database,
  HardDrive,
  TrendingUp,
  CircleCheck,
  CircleX,
} from "lucide-react";
import type { Snapshot, Run } from "../../packages/protocol";

const at = (r: Run) => new Date(r.created.replace(" ", "T") + "Z");
const bytes = (n: number) => {
  const i = Math.min(4, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024)));
  return (
    Number((n / 1024 ** i).toFixed(2)) +
    " " +
    ["B", "KiB", "MiB", "GiB", "TiB"][i]
  );
};
const statuses = ["success", "failed", "running"];
const getLabels = () => [t("Berhasil"), t("Gagal"), t("Berjalan")];
export function Overview({
  data,
  history,
  open,
  setup,
}: {
  data: Snapshot;
  history: boolean;
  open: (id: string) => void;
  setup: () => void;
}) {
  const labels = getLabels();
  const [filter, choose] = useState("all");
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const { profiles, services, runs } = data;
  const success = runs.filter((r) => r.status === "success");
  const recent = (n: number) =>
    runs.filter((r) => now - at(r).getTime() <= n * 86400000);
  const month = recent(30).filter((r) =>
    ["success", "failed"].includes(r.status),
  );
  const wins = month.filter((r) => r.status === "success").length;
  const rate = month.length
    ? Math.round((100 * wins) / month.length) + "%"
    : "—";
  const cards = [
    [t("Total job"), services.length, t("Service terdaftar"), Activity],
    [
      language === "id" ? "Jadwal aktif" : "Schedules",
      data.schedules.filter((s) => s.status !== "unverified").length,
      profiles.length + (language === "id" ? " server" : " servers"),
      CalendarClock,
    ],
    [
      language === "id" ? "Backup" : "Backups",
      success.length,
      t("Arsip berhasil"),
      Database,
    ],
    [
      t("Total data"),
      bytes(success.reduce((a, r) => a + r.size, 0)),
      t("Sebelum enkripsi"),
      HardDrive,
    ],
    [t("Rasio sukses"), rate, t("30 hari terakhir"), TrendingUp],
    [
      t("Berhasil"),
      recent(1).filter((r) => r.status === "success").length,
      t("24 jam terakhir"),
      CircleCheck,
    ],
    [
      t("Gagal"),
      recent(1).filter((r) => r.status === "failed").length,
      t("24 jam terakhir"),
      CircleX,
    ],
  ] as const;
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() + i - 13);
    const items = runs.filter((r) => at(r).toDateString() === d.toDateString());
    return {
      date: d.toLocaleDateString(language === "id" ? "id-ID" : "en-US", {
        day: "numeric",
        month: "short",
      }),
      counts: statuses.map((s) => items.filter((r) => r.status === s).length),
    };
  });
  const high =
    Math.ceil(
      Math.max(4, ...days.map((d) => d.counts.reduce((a, b) => a + b, 0))) / 4,
    ) * 4;
  const filtered = runs.filter((r) => filter === "all" || r.status === filter);
  const list = (
    <Panel className="recent">
      <Toolbar>
        <h2>{history ? t("Riwayat backup") : t("Job terbaru")}</h2>
        <Select
          aria-label={t("Filter status")}
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="all">{t("Semua")}</option>
          {statuses.map((s, i) => (
            <option key={s} value={s}>
              {labels[i]}
            </option>
          ))}
        </Select>
      </Toolbar>
      {filtered.slice(0, history ? undefined : 6).map((r) => {
        const svc = services.find((s) => s.id === r.serviceId);
        return (
          <Button
            className="run"
            key={r.id}
            onClick={() => svc && open(svc.profileId)}
          >
            <Database />
            <b>{svc?.name}</b>
            <span>{bytes(r.size)}</span>
            <span className={r.status}>
              {labels[statuses.indexOf(r.status)] || r.status}
            </span>
            <time>
              {at(r).toLocaleString(language === "id" ? "id-ID" : "en-US")}
            </time>
          </Button>
        );
      })}
      {!filtered.length && (
        <p>
          {runs.length
            ? t("Tidak ada job dengan status ini.")
            : t("Riwayat akan muncul setelah backup pertama.")}
        </p>
      )}
    </Panel>
  );
  if (history) return list;
  return (
    <div className="overview">
      <Toolbar>
        <div>
          <h1>Overview</h1>
          <p>{t("Ringkasan backup dan aktivitas server")}</p>
        </div>
        {!profiles.length && (
          <Button variant="primary" onClick={setup}>
            {t("Tambah server")}
          </Button>
        )}
      </Toolbar>
      <div className="stats">
        {cards.map(([title, count, desc, Icon], i) => (
          <StatCard
            key={title}
            label={title}
            value={count}
            caption={desc}
            icon={
              <Icon className={i === 5 ? "success" : i === 6 ? "failed" : ""} />
            }
          />
        ))}
      </div>
      <Panel className="activity">
        <h2>{t("Aktivitas backup")}</h2>
        <p>{t("14 hari terakhir")}</p>
        <div className="plot">
          {[0, 1, 2, 3, 4].map((n) => (
            <div key={n} className="gridline" style={{ bottom: 25 * n + "%" }}>
              <span>{(n * high) / 4}</span>
            </div>
          ))}
          {days.map((d) => (
            <div
              key={d.date}
              className="column"
              title={
                d.date +
                " · " +
                labels.map((l, i) => l + " " + d.counts[i]).join(", ")
              }
            >
              {d.counts.map((n, i) => (
                <div
                  key={i}
                  className={statuses[i]}
                  style={{ height: (n / high) * 100 + "%" }}
                />
              ))}
              <time>{d.date}</time>
            </div>
          ))}
          {!days.some((d) => d.counts.some(Boolean)) && (
            <span className="noData">
              {t("Belum ada aktivitas dalam 14 hari terakhir")}
            </span>
          )}
        </div>
        <div className="legend">
          {statuses.map((s, i) => (
            <span key={s}>
              <i className={s} />
              {labels[i]}
            </span>
          ))}
        </div>
      </Panel>
      <div className="bottom">
        {list}
        <Panel>
          <h2>{t("Status job")}</h2>
          <p>{t("30 hari terakhir")}</p>
          <div
            className="ring"
            style={{
              background: month.length
                ? "conic-gradient(#1bc76a 0 " +
                  rate +
                  ", #ed404b " +
                  rate +
                  " 100%)"
                : "#252525",
            }}
          >
            <strong>{rate}</strong>
          </div>
          <div className="legend">
            <span>
              {wins} {t("berhasil")}
            </span>
            <span>
              {month.length - wins} {t("gagal")}
            </span>
          </div>
        </Panel>
      </div>
    </div>
  );
}
