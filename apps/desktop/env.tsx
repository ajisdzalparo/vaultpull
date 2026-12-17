import {
  Button,
  Input,
  Textarea,
  Select,
  Panel,
  Toolbar,
  StatusMessage,
  Field,
} from "./components/base";
import { t } from "./i18n";
import { useState, useEffect } from "react";
import type {
  Service,
  Revision,
  Request,
  DiscoveredEnv,
} from "../../packages/protocol";
import { ScanSearch } from "lucide-react";
import { diff, format, parse, validate } from "../../packages/core/env";
import { call } from "./client";
type Stage = Extract<Request, { op: "read" }>["stage"];
export function Env({
  service,
  title,
  defaultPath,
  close,
}: {
  service: Service;
  title?: string;
  defaultPath?: string;
  close: () => void;
}) {
  const [stage, change] = useState<Stage>("local");
  return (
    <>
      <Toolbar>
        <Button onClick={close}>← Service</Button>
        <h2>{title || service.name} / Env & Secrets</h2>
      </Toolbar>
      <Select value={stage} onChange={(e) => change(e.target.value as Stage)}>
        {["local", "staging", "production"].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </Select>
      <Editor
        key={stage}
        stage={stage}
        service={service}
        projectHint={title || service.project}
        defaultPath={defaultPath}
      />
    </>
  );
}
function Editor({
  service,
  stage,
  projectHint,
  defaultPath,
}: {
  service: Service;
  stage: Stage;
  projectHint?: string;
  defaultPath?: string;
}) {
  const ctx = { serviceId: service.id, stage };
  const [rev, set] = useState<Revision>(),
    [raw, write] = useState(""),
    [example, template] = useState(""),
    [note, annotate] = useState("");
  const [mode, show] = useState(""),
    [query, search] = useState(""),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  const [path, target] = useState(
      defaultPath || service.envPath || "/srv/app/.env",
    ),
    [container, docker] = useState(service.container),
    [detected, setDetected] = useState<DiscoveredEnv[]>(),
    [scanning, setScanning] = useState(false),
    [preview, inspect] = useState<{
      raw: string;
      expected: string;
      source: string;
    }>();
  const [unit, name] = useState(service.container || "app"),
    [reload, select] = useState<"none" | "compose" | "systemd">("none"),
    [confirmWord, type] = useState(""),
    [password, pass] = useState("");
  function load(v: Revision) {
    set(v);
    write(v.raw);
    template(v.example);
    annotate("");
    inspect(undefined);
    show("");
    type("");
  }
  async function run(fn: () => Promise<unknown>) {
    wait(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(
        e instanceof SyntaxError
          ? t("Format tidak valid")
          : (e as Error).message,
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run(async () =>
      load(await call({ op: "read", serviceId: service.id, stage })),
    );
  }, [service.id, stage]);
  async function scanServer(silent = false) {
    setScanning(true);
    try {
      const items = await call<DiscoveredEnv[]>({
        op: "discoverEnv",
        id: service.profileId,
      });
      const hint = (projectHint || "").toLowerCase();
      const score = (x: DiscoveredEnv) =>
        hint &&
        (x.project?.toLowerCase() === hint ||
          x.path?.toLowerCase().includes("/" + hint + "/") ||
          x.container?.toLowerCase().startsWith(hint))
          ? 1
          : 0;
      const sorted = [...items].sort((a, b) => score(b) - score(a));
      setDetected(sorted);
      const bestFile = sorted.find((x) => x.path)?.path;
      if (bestFile) target((prev) => (prev === "/srv/app/.env" ? bestFile : prev));
    } catch (e) {
      if (!silent) say((e as Error).message);
    } finally {
      setScanning(false);
    }
  }
  useEffect(() => {
    void scanServer(true);
  }, [service.profileId]);
  useEffect(() => {
    const hide = () => show("");
    const t = setTimeout(hide, 30000);
    window.addEventListener("blur", hide);
    return () => {
      clearTimeout(t);
      window.removeEventListener("blur", hide);
    };
  }, [mode]);
  if (!rev) return <p>{t(msg || "Memuat…")}</p>;
  const base = rev.version,
    dirty = raw !== rev.raw || example !== rev.example;
  let rows: ReturnType<typeof parse> = [],
    error = "";
  try {
    rows = parse(raw);
    validate(raw, example);
  } catch (e) {
    error =
      e instanceof SyntaxError
        ? t("Kutip atau escape salah")
        : (e as Error).message;
  }
  function update(i: number, line?: string) {
    const lines = raw.split(/\r?\n/);
    if (line === undefined) lines.splice(i, 1);
    else lines[i] = line;
    write(lines.join("\n"));
  }
  async function save(text: string) {
    validate(text, example);
    load(await call({ op: "save", ...ctx, base, raw: text, note, example }));
    say(t("Revisi tersimpan"));
  }
  async function pull(container?: string, customPath?: string) {
    const usePath = customPath ?? path;
    const result = await call<{ raw: string; expected: string }>({
      op: "pull",
      ...ctx,
      path: usePath,
      container,
    });
    diff(rev!.raw, result.raw);
    inspect({ ...result, source: container || "" });
    type("");
    return result;
  }
  async function pullAndSave(customPath: string) {
    target(customPath);
    const result = await pull(undefined, customPath);
    await save(result.raw);
  }
  async function download(kind: string) {
    if (
      kind !== "enc" &&
      !confirm(t("File berisi rahasia tanpa enkripsi. Simpan?"))
    )
      return;
    const data =
      kind === "enc"
        ? await call<string>({ op: "export", raw, password })
        : format(raw, kind);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data]));
    a.download = kind === "env" ? ".env" : ".env." + kind;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    pass("");
  }
  return (
    <>
      <StatusMessage>{t(msg)}</StatusMessage>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, minWidth: 0 }}>
        <Panel>
          <Toolbar>
            <h2>
              v{base} {dirty ? t("· Belum disimpan") : ""}
            </h2>
            <div>
              <Button onClick={() => show(mode === "raw" ? "" : "raw")}>
                {mode === "raw" ? t("Tabel") : t("Raw · 30 dtk")}
              </Button>
              <Button onClick={() => show(mode === "all" ? "" : "all")}>
                {mode ? t("Sembunyikan") : t("Reveal · 30 dtk")}
              </Button>
            </div>
          </Toolbar>
          {mode === "raw" ? (
            <Textarea
              spellCheck={false}
              rows={12}
              value={raw}
              onChange={(e) => write(e.target.value)}
            />
          ) : (
            <>
              <Input
                placeholder={t("Cari key")}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {rows.map(({ key, value, comment }, i) =>
                key && key.toLowerCase().includes(query.toLowerCase()) ? (
                  <div key={i} className="row">
                    <Input
                      aria-label="Key"
                      value={key}
                      onChange={(e) =>
                        update(i, e.target.value + "=" + value + " " + comment)
                      }
                    />
                    <Input
                      aria-label="Value"
                      autoComplete="off"
                      type={mode === "all" ? "text" : "password"}
                      value={value}
                      onChange={(e) =>
                        update(i, key + "=" + e.target.value + " " + comment)
                      }
                    />
                    <Input
                      aria-label={t("Komentar")}
                      placeholder={t("Komentar")}
                      value={comment.slice(1)}
                      onChange={(e) =>
                        update(i, key + "=" + value + " #" + e.target.value)
                      }
                    />
                    <Button onClick={() => update(i)}>{t("Hapus")}</Button>
                  </div>
                ) : null,
              )}
              <Button
                onClick={() =>
                  write(raw + (raw ? "\n" : "") + "KEY_" + rows.length + "=")
                }
              >
                + Key
              </Button>
            </>
          )}
          <details>
            <summary>{t("Validasi .env.example")}</summary>
            <p>{t("Tempel template tanpa rahasia. Semua key wajib diisi.")}</p>
            {mode ? (
              <Textarea
                value={example}
                onChange={(e) => template(e.target.value)}
              />
            ) : (
              <Button onClick={() => show("all")}>
                {t("Edit template · 30 dtk")}
              </Button>
            )}
          </details>
          <StatusMessage>{t(error)}</StatusMessage>
          <Input
            placeholder={t("Catatan revisi")}
            value={note}
            onChange={(e) => annotate(e.target.value)}
          />
          <Button
            variant="primary"
            disabled={!!error}
            onClick={() => run(() => save(raw))}
          >
            {t("Simpan revisi")}
          </Button>
        </Panel>
        <Panel>
          <Toolbar>
            <h2>{t("Sinkronisasi SSH")}</h2>
            <Button
              disabled={busy || scanning}
              onClick={() => void scanServer(false)}
            >
              <ScanSearch />
              {scanning ? t("Memindai…") : t("Pindai .env dari Server")}
            </Button>
          </Toolbar>
          {detected && detected.some((d) => d.path) && (
            <div className="envDetected">
              <small>{t("File .env terdeteksi di server:")}</small>
              {detected
                .filter((d) => d.path)
                .map((d) => (
                  <div className="envItem" key={d.path}>
                    <div>
                      {d.project && <span>{d.project}</span>}{" "}
                      <code>{d.path}</code>
                    </div>
                    <div className="envItemActions">
                      <Button
                        disabled={busy || dirty}
                        variant="primary"
                        onClick={() => run(() => pullAndSave(d.path!))}
                      >
                        {t("Tarik & Simpan")}
                      </Button>
                      <Button
                        disabled={busy}
                        onClick={() => {
                          target(d.path!);
                          void run(() => pull(undefined, d.path!));
                        }}
                      >
                        Preview
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          )}
          <Input
            value={path}
            onChange={(e) => {
              target(e.target.value);
              inspect(undefined);
            }}
          />
          <Button onClick={() => run(() => pull())}>
            {t("Pull file / Preview push")}
          </Button>
          <div className="row">
            <Input
              list="env-containers"
              value={container}
              placeholder={t("Nama container")}
              onChange={(e) => {
                docker(e.target.value);
                inspect(undefined);
              }}
            />
            {detected && detected.some((d) => d.container) && (
              <datalist id="env-containers">
                {detected
                  .filter((d) => d.container)
                  .map((d) => (
                    <option key={d.container} value={d.container} />
                  ))}
              </datalist>
            )}
            <Button
              disabled={!container}
              onClick={() => run(() => pull(container))}
            >
              Docker inspect
            </Button>
          </div>
          {preview && (
            <>
              <h3>Vault → {preview.source || path}</h3>
              {diff(rev.raw, preview.raw).map((d) => (
                <p key={d.key}>
                  {t(d.status)} · <code>{d.key}</code>
                </p>
              ))}
              {!diff(rev.raw, preview.raw).length && (
                <p>{t("Key dan nilai identik")}</p>
              )}
              <Button
                disabled={dirty}
                onClick={() => run(() => save(preview.raw))}
              >
                {t("Simpan hasil pull")}
              </Button>
              {!preview.source && base > 0 && !dirty && (
                <>
                  <h3>
                    Push v{base} {t("ke")} {stage}
                  </h3>
                  <Select
                    value={reload}
                    onChange={(e) => select(e.target.value as typeof reload)}
                  >
                    <option value="none">{t("Tanpa reload")}</option>
                    <option value="compose">Docker Compose</option>
                    <option value="systemd">systemd</option>
                  </Select>
                  {reload !== "none" && (
                    <Input
                      value={unit}
                      onChange={(e) => name(e.target.value)}
                    />
                  )}
                  <Input
                    placeholder={t("Ketik PUSH")}
                    value={confirmWord}
                    onChange={(e) => type(e.target.value)}
                  />
                  <Button
                    disabled={confirmWord !== "PUSH"}
                    onClick={() =>
                      run(async () => {
                        say(
                          await call({
                            op: "push",
                            ...ctx,
                            version: base,
                            expected: preview.expected,
                            path,
                            reload,
                            unit,
                            confirm: "PUSH",
                          }),
                        );
                        inspect(undefined);
                        type("");
                      })
                    }
                  >
                    Push file
                  </Button>
                </>
              )}
            </>
          )}
        </Panel>
        <Panel>
          <h2>{t("Riwayat")}</h2>
          <p>{rev.note}</p>
          {rev.history.map((v) => (
            <Toolbar key={v.version}>
              v{v.version} · {v.created} UTC{" "}
              <Button
                disabled={dirty || v.version === base}
                onClick={() =>
                  run(async () =>
                    load(
                      await call({
                        op: "rollback",
                        ...ctx,
                        base,
                        version: v.version,
                      }),
                    ),
                  )
                }
              >
                {t("Rollback lokal")}
              </Button>
            </Toolbar>
          ))}
        </Panel>
        <Panel>
          <h2>{t("Portabilitas")}</h2>
          <Input
            type="password"
            placeholder={t("Passphrase .enc · minimal 12 karakter")}
            value={password}
            onChange={(e) => pass(e.target.value)}
          />
          {["env", "json", "yaml", "enc"].map((k) => (
            <Button
              key={k}
              disabled={!!error || (k === "enc" && password.length < 12)}
              onClick={() => run(() => download(k))}
            >
              {t("Ekspor .")}
              {k}
            </Button>
          ))}
          <Field>
            {t("Impor .env.enc")}
            <Input
              type="file"
              disabled={password.length < 12}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file)
                  void run(async () => {
                    write(
                      await call({
                        op: "import",
                        password,
                        data: await file.text(),
                      }),
                    );
                    pass("");
                  });
              }}
            />
          </Field>
        </Panel>
      </fieldset>
    </>
  );
}
