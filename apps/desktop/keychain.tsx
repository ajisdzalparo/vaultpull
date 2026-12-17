import {
  Button,
  Input,
  Textarea,
  Select,
  FormPanel,
  Panel,
  Toolbar,
  StatusMessage,
  Field,
  PasswordField,
} from "./components/base";
import { t } from "./i18n";
import { useState } from "react";
import { KeyRound, Lock, Plus, Upload, Server } from "lucide-react";
import type { Identity, Profile, Snapshot } from "../../packages/protocol";
import { call } from "./client";
type Props = {
  data: Snapshot;
  busy: boolean;
  action: (fn: () => Promise<unknown>, success?: string) => Promise<void>;
};
function NewIdentity({
  action,
  busy,
  done,
  user,
}: {
  action: Props["action"];
  busy: boolean;
  done: (i?: Identity) => void;
  user: string;
}) {
  const [kind, choose] = useState("key"),
    [key, setKey] = useState(""),
    [file, setFile] = useState(""),
    [error, report] = useState(""),
    [reading, read] = useState(false);
  return (
    <FormPanel
      className="connection"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget),
          field = (name: string) => String(fd.get(name) ?? "");
        void action(
          async () =>
            done(
              await call<Identity>({
                op: "identity",
                name: field("name"),
                user: field("user"),
                secret: {
                  password: field("password"),
                  passphrase: field("passphrase"),
                  privateKey: kind === "key" ? key.trim() : "",
                },
              }),
            ),
          t("Kredensial disimpan di Keychain"),
        );
      }}
    >
      <h2>
        <KeyRound />
        {t("Tambah ke Keychain")}
      </h2>
      <p>{t("Simpan sekali untuk dipakai di beberapa server.")}</p>
      <div className="pair">
        <Field>
          {t("Nama kredensial")}
          <Input
            required
            maxLength={100}
            name="name"
            autoFocus
            placeholder="AtmarbyteSSH"
          />
        </Field>
        <Field>
          {t("Username default (opsional)")}
          <Input
            name="user"
            defaultValue={user}
            placeholder="atmarbyte"
            pattern="[a-zA-Z0-9_][a-zA-Z0-9_.\-]*"
          />
        </Field>
      </div>
      <div className="methods">
        {["key", "password"].map((k) => (
          <Button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => choose(k)}
          >
            {k === "key" ? (
              <>
                <KeyRound />
                SSH key
              </>
            ) : (
              <>
                <Lock />
                Password
              </>
            )}
          </Button>
        ))}
      </div>
      {kind === "key" ? (
        <>
          <Field className="upload">
            <Upload />
            {file || t("Pilih file private key")}
            <Input
              type="file"
              disabled={reading}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                e.target.value = "";
                setFile("");
                setKey("");
                report("");
                read(true);
                try {
                  if (f.size > 1048576 || f.name.endsWith(".pub"))
                    throw Error();
                  setKey(await f.text());
                  setFile(f.name);
                } catch {
                  report(
                    t("Pilih file private key maksimal 1 MiB, bukan file .pub"),
                  );
                } finally {
                  read(false);
                }
              }}
            />
          </Field>
          {!file ? (
            <Field>
              {t("Atau tempel private key")}
              <Textarea
                className="private"
                rows={4}
                required
                spellCheck={false}
                autoComplete="off"
                value={key}
                onChange={(e) => {
                  setKey(e.target.value);
                  report("");
                }}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
              />
            </Field>
          ) : (
            <Button
              type="button"
              onClick={() => {
                setKey("");
                setFile("");
              }}
            >
              {t("Lepas file")}
            </Button>
          )}
          <StatusMessage>{error}</StatusMessage>
          <PasswordField
            key="pass"
            name="passphrase"
            label={t("Passphrase private key (jika ada)")}
          />
          <details>
            <summary>{t("Tambahkan password akun server")}</summary>
            <PasswordField name="password" label={t("Password server")} />
          </details>
        </>
      ) : (
        <PasswordField
          key="password"
          required
          name="password"
          label={t("Password akun server")}
        />
      )}
      <p>
        {t(
          "Kredensial dienkripsi di perangkat ini. File asli tetap di tempatnya.",
        )}
      </p>
      <footer>
        <Button type="button" onClick={() => done()}>
          {t("Batal")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={busy || reading || !!error}
        >
          {t("Simpan di Keychain")}
        </Button>
      </footer>
    </FormPanel>
  );
}
function method(i: Identity) {
  return i.fingerprint
    ? i.hasPassword
      ? "SSH key + password"
      : "SSH key"
    : "Password";
}
export function Keychain(props: Props) {
  const { data, busy, action } = props;
  const [adding, add] = useState(false),
    [editing, edit] = useState("");
  if (adding) return <NewIdentity {...props} user="" done={() => add(false)} />;
  return (
    <div className="library">
      <Toolbar>
        <h1>Keychain</h1>
        <Button variant="primary" onClick={() => add(true)}>
          <Plus />
          {t("Tambah kredensial")}
        </Button>
      </Toolbar>
      {!data.identities.length && (
        <Panel>
          <h2>
            <KeyRound />
            {t("Simpan akun server dan SSH key")}
          </h2>
          <p>
            {t(
              "Impor private key atau simpan password, lalu pilih namanya saat menambah VPS.",
            )}
          </p>
        </Panel>
      )}
      {data.identities.map((i) => {
        const profiles = data.profiles.filter((p) => p.identityId === i.id);
        return (
          <Panel key={i.id}>
            <h2>
              {i.fingerprint ? <KeyRound /> : <Lock />}
              {i.name}
            </h2>
            <p>
              {method(i)} · {i.user || "Username per server"}
            </p>
            {i.fingerprint && <code>{i.fingerprint}</code>}
            <p>
              {profiles.length
                ? t("Dipakai oleh") +
                  " " +
                  profiles.map((p) => p.name).join(", ")
                : t("Belum dipakai")}
            </p>
            {editing === i.id ? (
              <FormPanel
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(
                    new FormData(e.currentTarget).get("name"),
                  );
                  void action(async () => {
                    await call({ op: "renameIdentity", id: i.id, name });
                    edit("");
                  });
                }}
              >
                <Input
                  name="name"
                  required
                  defaultValue={i.name}
                  maxLength={100}
                />
                <Button type="submit" disabled={busy}>
                  {t("Simpan")}
                </Button>
                <Button type="button" onClick={() => edit("")}>
                  {t("Batal")}
                </Button>
              </FormPanel>
            ) : (
              <Button onClick={() => edit(i.id)}>{t("Ganti nama")}</Button>
            )}
            <Button
              disabled={busy || !!profiles.length}
              onClick={() => {
                if (
                  confirm(t("Hapus") + " " + i.name + " " + t("dari Keychain?"))
                )
                  void action(
                    () => call({ op: "removeIdentity", id: i.id }),
                    t("Kredensial dihapus"),
                  );
              }}
            >
              {t("Hapus")}
            </Button>
          </Panel>
        );
      })}
    </div>
  );
}
export function ProfileEditor(
  props: Props & {
    profile: Profile;
    edit: (p?: Profile) => void;
    select: (id: string) => void;
  },
) {
  const { profile: p, edit, select, data, action, busy } = props;
  const [adding, add] = useState(false);
  const old = data.profiles.find((x) => x.id === p.id);
  const legacy = old?.keyPath;
  const value = p.identityId || (p.keyPath ? "legacy" : "password");
  function pick(i?: Identity) {
    add(false);
    if (i)
      edit({ ...p, identityId: i.id, user: i.user || p.user, keyPath: "" });
  }
  if (adding) return <NewIdentity {...props} user={p.user} done={pick} />;
  return (
    <FormPanel
      className="connection"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        const password = String(
          new FormData(e.currentTarget).get("password") ?? "",
        );
        void action(async () => {
          await call({ op: "profile", profile: p, password });
          select(p.id);
        });
      }}
    >
      <h2>
        <Server />
        {old ? t("Edit server") : t("Tambah server")}
      </h2>
      <div className="pair">
        <Field>
          {t("Nama server")}
          <Input
            required
            value={p.name}
            onChange={(e) => edit({ ...p, name: e.target.value })}
            placeholder="Portfolio"
          />
        </Field>
        <Field>
          {t("Provider (opsional)")}
          <Input
            value={p.provider}
            onChange={(e) => edit({ ...p, provider: e.target.value })}
            placeholder="Biznet"
          />
        </Field>
      </div>
      <div className="pair host">
        <Field>
          {t("Alamat IP atau domain")}
          <Input
            required
            value={p.host}
            placeholder="203.0.113.10"
            onChange={(e) => edit({ ...p, host: e.target.value.trim() })}
          />
        </Field>
        <Field>
          {t("Port SSH")}
          <Input
            required
            type="number"
            min="1"
            max="65535"
            value={p.port || ""}
            onChange={(e) => edit({ ...p, port: Number(e.target.value) })}
          />
        </Field>
      </div>
      <h2>
        <KeyRound />
        {t("Akun server")}
      </h2>
      <Field>
        {t("Kredensial")}
        <Select
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            const i = data.identities.find((x) => x.id === v);
            if (i) pick(i);
            else
              edit({
                ...p,
                identityId: undefined,
                keyPath: v === "legacy" ? legacy || "" : "",
              });
          }}
        >
          <option value="password">{t("Password khusus server ini")}</option>
          {legacy && (
            <option value="legacy">
              {t("File SSH lama ·")} {legacy}
            </option>
          )}
          <optgroup label="Keychain">
            {data.identities.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {method(i)}
              </option>
            ))}
          </optgroup>
        </Select>
      </Field>
      <Button type="button" variant="link" onClick={() => add(true)}>
        <Plus />
        {t("Tambah akun atau SSH key ke Keychain")}
      </Button>
      <Field>
        {t("Username server")}
        <Input
          required
          value={p.user}
          placeholder="atmarbyte"
          onChange={(e) => edit({ ...p, user: e.target.value.trim() })}
        />
      </Field>
      {value === "password" && (
        <PasswordField
          name="password"
          label={t("Password akun server")}
          required={
            !old ||
            !!old.identityId ||
            !!old.keyPath ||
            old.host !== p.host ||
            old.user !== p.user ||
            old.port !== p.port
          }
        />
      )}
      {value === "password" && old && !old.keyPath && !old.identityId && (
        <p>
          {t(
            "Kosongkan untuk tetap memakai password lama jika alamat dan akun sama.",
          )}
        </p>
      )}
      <footer>
        <Button type="button" onClick={() => edit()}>
          {t("Batal")}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {t("Simpan server")}
        </Button>
      </footer>
    </FormPanel>
  );
}
