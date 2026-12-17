import {ServiceEditor,objectStore} from "./components/ServiceEditor";
import { CalendarClock, ShieldCheck } from "lucide-react";
import { ScheduleEditor, ScheduleSummary } from "./components/ScheduleEditor";
import { HostCheck } from "./components/HostCheck";
import { LocalAccess, Login } from "./components/LocalAccess";
import {
  Button,
  Input,
  Panel,
  Toolbar,
  StatusMessage,
} from "./components/base";
import { t, language, setLocale } from "./i18n";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Server,
  Lock,
  Database,
  ArrowDownToLine,
  KeyRound,
} from "lucide-react";
import type { Snapshot, Profile, Service } from "../../packages/protocol";
import { Env } from "./env";
import "./ui.css";
import { Keychain, ProfileEditor } from "./keychain";
import { Title } from "./components/TitleBar";
import { Overview } from "./dashboard";
import { LayoutDashboard, History, Rocket, SquareTerminal } from "lucide-react";
import { call } from "./client";
const blank = (): Profile => ({
  id: crypto.randomUUID(),
  name: "",
  provider: "",
  host: "",
  port: 22,
  user: "",
  keyPath: "",
});
setLocale(localStorage.getItem("locale") === "en" ? "en" : "id");
function App() {
  const [locale, update] = useState(language);
  useEffect(() => {
    const sync = () => update(language);
    window.addEventListener("locale", sync);
    return () => window.removeEventListener("locale", sync);
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    void window.vault.control(locale);
  }, [locale]);
  const [data, set] = useState<Snapshot>({
    identities: [],
    schedules: [],
    profiles: [],
    services: [],
    runs: [],
    initialized: false,
    recovery: false,
    hello: false,
    unlocked: false,
  });
  const [page, go] = useState("Overview");
  const [scheduling, schedule] = useState<Service>();
  const [id, select] = useState(""),
    [profile, edit] = useState<Profile>(),
    [service, configure] = useState<Service>(),
    [env, show] = useState<Service>();
  const [restoreId, chooseRun] = useState(""),
    [confirmation, confirmRestore] = useState("");
  const [message, say] = useState(""),
    [busy, wait] = useState(false);
  const active = data.profiles.find((p) => p.id === id) ?? data.profiles[0];
  const refresh = async () => set(await call<Snapshot>({ op: "list" }));
  async function action(fn: () => Promise<unknown>, success = t("Tersimpan")) {
    wait(true);
    say(t("Memproses…"));
    try {
      await fn();
      say(success);
    } catch (e) {
      say((e as Error).message);
    } finally {
      await refresh();
      wait(false);
    }
  }
  useEffect(() => {
    void refresh();
    window.vault.scheduleChanged(() => void refresh());
    window.vault.progress((n) =>
      say((n / 1048576).toFixed(2) + " " + t("MiB ditransfer")),
    );
  }, []);
  if (!data.unlocked)
    return (
      <>
        <Title label={t("Vault lokal")} />
        <Login
          data={data}
          busy={busy}
          action={action}
          message={t(message)}
        />
      </>
    );
  const remove = (id: string) => {
    if (confirm(t("Hapus item ini? Item dengan riwayat akan dipertahankan.")))
      void action(() => call({ op: "remove", id }), t("Dihapus"));
  };
  function nav(next: string) {
    schedule(undefined);
    go(next);
    show(undefined);
    edit(undefined);
    configure(undefined);
    say("");
    chooseRun("");
    confirmRestore("");
  }
  function server(id: string) {
    nav("Server");
    select(id);
  }
  function setup() {
    nav("Tambah server");
    edit(blank());
  }
  const props = { data, busy, action };
  return (
    <>
      <Title
        label={
          profile
            ? t("Profil VPS")
            : service
              ? "Service"
              : env
                ? "Env & Secrets"
                : page === "Overview"
                  ? "Dashboard"
                  : t(page)
        }
      />
      <div className="layout">
        <aside>
          <small>{t("Umum")}</small>
          <Button
            className={page === "Overview" ? "selected" : ""}
            onClick={() => nav("Overview")}
          >
            <LayoutDashboard />
            Overview
          </Button>
          <Button
            className={page === "Tambah server" ? "selected" : ""}
            onClick={setup}
          >
            <Rocket />
            {t("Tambah server")}
          </Button>
          <small>Backup</small>
          <Button
            className={page === "Sumber" ? "selected" : ""}
            onClick={() => nav("Sumber")}
          >
            <Database />
            {t("Sumber")}
          </Button>
          <Button
            className={page === "Riwayat" ? "selected" : ""}
            onClick={() => nav("Riwayat")}
          >
            <History />
            {t("Riwayat")}
          </Button>
          <Button
            className={page === "Jadwal" ? "selected" : ""}
            onClick={() => nav("Jadwal")}
          >
            <CalendarClock />
            {t("Jadwal")}
          </Button>
          <small>{t("Akses")}</small>
          <Button
            className={page === "Keychain" ? "selected" : ""}
            onClick={() => nav("Keychain")}
          >
            <KeyRound />
            Keychain
          </Button>
          <Button
            className={page === "Env & Secrets" ? "selected" : ""}
            onClick={() => nav("Env & Secrets")}
          >
            <SquareTerminal />
            Env & Secrets
          </Button>
          <Button
            className={page === "Keamanan" ? "selected" : ""}
            onClick={() => nav("Keamanan")}
          >
            <ShieldCheck />
            {t("Keamanan")}
          </Button>
          {data.profiles.length > 0 && <small>Server</small>}
          {data.profiles.map((p) => (
            <Button
              className={page === "Server" && p === active ? "selected" : ""}
              key={p.id}
              onClick={() => server(p.id)}
            >
              <Server />
              {p.name}
            </Button>
          ))}
          <div className="lock">
            <Button
              disabled={busy}
              onClick={() => {
                nav("Overview");
                void action(() => call({ op: "lock" }), "");
              }}
            >
              <Lock />
              {t("Kunci vault")}
            </Button>
          </div>
        </aside>
        <main key={page}>
          <StatusMessage>{t(message)}</StatusMessage>
          {scheduling ? (
            <ScheduleEditor
              key={scheduling.id}
              service={scheduling}
              job={data.schedules.find((j) => j.serviceId === scheduling.id)}
              busy={busy}
              close={() => schedule(undefined)}
              save={(rule) =>
                void action(async () => {
                  await call({
                    op: "schedule",
                    serviceId: scheduling.id,
                    rule,
                  });
                  schedule(undefined);
                }, t("Jadwal tersimpan"))
              }
            />
          ) : page === "Jadwal" ? (
            <>
              <h1>{t("Jadwal backup")}</h1>
              <p>
                {t("Waktu lokal perangkat")} ·{" "}
                {Intl.DateTimeFormat().resolvedOptions().timeZone}
              </p>
              {!data.services.length && (
                <Panel>
                  <p>{t("Tambahkan service dari halaman server.")}</p>
                  <Button
                    onClick={() => (active ? server(active.id) : setup())}
                  >
                    {active ? t("Kelola server") : t("Tambah server")}
                  </Button>
                </Panel>
              )}
              {data.services.map((s) => (
                <Panel key={s.id}>
                  <Toolbar>
                    <h2>
                      {data.profiles.find((p) => p.id === s.profileId)?.name} /{" "}
                      {s.name}
                    </h2>
                    <Button disabled={objectStore(s)} onClick={() => schedule(s)}>
                      <CalendarClock />
                      {t("Atur jadwal")}
                    </Button>
                  </Toolbar>
                  <ScheduleSummary
                    job={data.schedules.find((j) => j.serviceId === s.id)}
                  />
                </Panel>
              ))}
            </>
          ) : profile ? (
            <ProfileEditor
              key={profile.id}
              {...props}
              profile={profile}
              select={server}
              edit={(p) => {
                edit(p);
                if (!p && page === "Tambah server") go("Overview");
              }}
            />
          ) : page === "Keychain" ? (
            <Keychain {...props} />
          ) : page === "Keamanan" ? (
            <LocalAccess {...props} />
          ) : page === "Overview" || page === "Riwayat" ? (
            <Overview
              data={data}
              history={page === "Riwayat"}
              open={server}
              setup={setup}
            />
          ) : !env && (page === "Sumber" || page === "Env & Secrets") ? (
            <>
              <h1>{t(page)}</h1>
              {data.profiles.map((p) => (
                <Panel key={p.id}>
                  <Toolbar>
                    <h2>
                      <Server />
                      {p.name}
                    </h2>
                    <Button onClick={() => server(p.id)}>
                      {t("Kelola server")}
                    </Button>
                  </Toolbar>
                  {!data.services.some((s) => s.profileId === p.id) && (
                    <p>{t("Tambahkan service dari halaman server.")}</p>
                  )}
                  {data.services
                    .filter((s) => s.profileId === p.id)
                    .map((s) => (
                      <Button
                        className="run"
                        key={s.id}
                        onClick={() => {
                          if (page === "Sumber") server(p.id);
                          else show(s);
                        }}
                      >
                        <Database />
                        {s.name}
                        <span>{s.engine}</span>
                      </Button>
                    ))}
                </Panel>
              ))}
              {!data.profiles.length && (
                <Button onClick={setup}>{t("Tambah server pertama")}</Button>
              )}
            </>
          ) : service ? (<ServiceEditor key={service.id} initial={service} existing={data.services} busy={busy} action={action} close={()=>configure(undefined)}/>
) : env ? (
            <Env service={env} close={() => show(undefined)} />
          ) : !active ? (
            <Panel>
              <Server size={40} />
              <h1>{t("Hubungkan VPS pertama")}</h1>
              <p>
                {t(
                  "Tambahkan profil SSH untuk membuat backup dan mengelola konfigurasi service.",
                )}
              </p>
              <Button variant="primary" onClick={() => edit(blank())}>
                {t("Tambah VPS")}
              </Button>
            </Panel>
          ) : (
            <>
              <small>
                {active.provider} / {active.user}@{active.host}
              </small>
              <h1>{active.name}</h1>
              <Button
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    const result = await call<string>({
                      op: "probe",
                      id: active.id,
                    });
                    if (result !== "OK")
                      throw Error(t("Verifikasi dibatalkan"));
                  }, t("SSH terhubung"))
                }
              >
                Test SSH
              </Button>
              <Button onClick={() => edit(active)}>{t("Edit profil")}</Button>
              <Button variant="danger" onClick={() => remove(active.id)}>
                {t("Hapus")}
              </Button>
              <Toolbar>
                <h2>Service</h2>
                <Button
                  variant="primary"
                  onClick={() =>
                    configure({
                      id: crypto.randomUUID(),
                      profileId: active.id,
                      name: "",
                      engine: "postgres",
                      target: "",
                      mode: "bare",
                      container: "",
                      dbUser: "postgres",
                    })
                  }
                >
                  + Service
                </Button>
              </Toolbar>
              {data.services
                .filter((s) => s.profileId === active.id)
                .map((s) => (
                  <Panel key={s.id}>
                    <h2>
                      <Database />
                      {s.name}
                    </h2>
                    <p>
                      {s.engine} · {s.target} · {objectStore(s)?t("Konfigurasi saja. Transfer S3 belum tersedia."):s.mode}
                    </p>
                    <ScheduleSummary
                      job={data.schedules.find((j) => j.serviceId === s.id)}
                    />
                    <Button
                      disabled={busy||objectStore(s)}
                      variant="primary"
                      onClick={() =>
                        action(
                          () => call({ op: "backup", id: s.id }),
                          t("Backup selesai"),
                        )
                      }
                    >
                      <ArrowDownToLine />
                      Backup
                    </Button>
                    <Button onClick={() => show(s)}>
                      <KeyRound />
                      Env & Secrets
                    </Button>
                    <Button disabled={objectStore(s)} onClick={() => schedule(s)}>
                      <CalendarClock />
                      {t("Atur jadwal")}
                    </Button>
                    <Button onClick={() => configure(s)}>Edit</Button>
                    <Button
                      onClick={() =>
                        configure({
                          ...s,
                          id: crypto.randomUUID(),
                          name: s.name + " copy",
                        })
                      }
                    >
                      {t("Duplikat")}
                    </Button>
                    <Button variant="danger" onClick={() => remove(s.id)}>
                      {t("Hapus")}
                    </Button>
                    {data.runs
                      .filter((r) => r.serviceId === s.id)
                      .map((r) => (
                        <Toolbar key={r.id}>
                          <code>
                            {r.created} UTC ·{" "}
                            {t(
                              (
                                {
                                  success: "Berhasil",
                                  failed: "Gagal",
                                  running: "Berjalan",
                                } as Record<string, string>
                              )[r.status] ?? r.status,
                            )}{" "}
                            · {r.size} B
                          </code>
                          {restoreId === r.id && (
                            <Input
                              placeholder={t(
                                "Ketik RESTORE untuk menimpa target",
                              )}
                              value={confirmation}
                              onChange={(e) => confirmRestore(e.target.value)}
                            />
                          )}
                          {r.status === "success" && (
                            <Button
                              disabled={busy}
                              onClick={() => {
                                if (restoreId !== r.id) {
                                  chooseRun(r.id);
                                  confirmRestore("");
                                  return;
                                }
                                if (confirmation === "RESTORE") {
                                  chooseRun("");
                                  confirmRestore("");
                                  void action(
                                    () =>
                                      call({
                                        op: "restore",
                                        id: r.id,
                                        confirm: "RESTORE",
                                      }),
                                    t("Proses restore berakhir"),
                                  );
                                }
                              }}
                            >
                              Restore
                            </Button>
                          )}
                        </Toolbar>
                      ))}
                  </Panel>
                ))}
            </>
          )}
        </main>
      </div>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  window.hostCheck ? <HostCheck /> : <App />,
);
