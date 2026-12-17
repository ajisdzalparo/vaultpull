import {discover} from "../../packages/core/discovery";import {id as serverId} from "../../packages/protocol";
import { confirmHost } from "./host-check";
import { language, setLocale, t } from "./i18n";
import {
  app,
  BrowserWindow,
  ipcMain,
  safeStorage,
  dialog,
  Tray,
  Menu,
  nativeImage,
} from "electron";
import { join, dirname } from "node:path";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import {execFile} from "node:child_process"
import {promisify} from "node:util"
import { Worker } from "node:worker_threads";
import { randomUUID } from "node:crypto";
import { request, identitySecret, type Request } from "../../packages/protocol";
import { Store } from "../../packages/core/store";
import {
  connect,
  inspectIdentity,
  pull,
  exec,
  pushCommand,
  quote,
} from "../../packages/core/ssh";
import { validate } from "../../packages/core/env";
import { sha, seal, open } from "../../packages/core/crypto";
import { command } from "../../packages/core/adapter";
const uninstaller = join(dirname(process.execPath), "Uninstall VaultPull.exe");
async function uninstall() {
  win.show();
  if (busy.size) {
    dialog.showErrorBox("VaultPull", t("Tunggu hingga semua operasi selesai."));
    return;
  }
  if (
    !(await confirm(
      t(
        "Keluar dan buka uninstaller VaultPull? Vault dan Keychain tetap disimpan.",
      ),
    )) ||
    busy.size ||
    quitting
  )
    return;
  const child = spawn(uninstaller, ["/currentuser"], {
    shell: false,
    detached: true,
    stdio: "ignore",
    cwd: app.getPath("temp"),
  });
  child.once("error", () =>
    dialog.showErrorBox("VaultPull", t("Uninstaller tidak dapat dibuka.")),
  );
  child.once("spawn", () => {
    child.unref();
    app.quit();
  });
}
function refreshTray() {
  if (tray) {
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: t("Buka VaultPull"), click: () => win.show() },
        {
          label: t("Hapus instalasi VaultPull…"),
          visible:
            process.platform === "win32" &&
            app.isPackaged &&
            !process.env.PORTABLE_EXECUTABLE_FILE &&
            existsSync(uninstaller),
          click: () => void uninstall(),
        },
        { label: t("Keluar"), click: () => app.quit() },
      ]),
    );
  }
}
let store: Store,
  win: BrowserWindow,
  tray: Tray,
  quitting = false;
const busy = new Set<string>();
const getDir = () => app.getPath("userData");
let verifying=false
async function hello(locked:boolean){
 if(verifying||process.platform!=="win32"||!win.isVisible()||!win.isFocused())throw Error("Windows Hello tidak tersedia")
 const exe=join(app.isPackaged?process.resourcesPath:__dirname,"vaultpull-hello.exe")
 const handle=win.getNativeWindowHandle().readBigUInt64LE().toString()
 const epoch=lockEpoch
 verifying=true
 try{
 const result=await promisify(execFile)(exe,[handle,language],{windowsHide:true,timeout:60000})
 if(epoch!==lockEpoch||result.stdout.trim()!=="VERIFIED"||!win.isVisible()||locked!==!store.key)throw Error()
 }catch{throw Error("Windows Hello tidak tersedia atau dibatalkan")}
 finally{verifying=false}
}
let lockEpoch=0
async function confirm(message: string) {
  return (
    (
      await dialog.showMessageBox(win, {
        type: "warning",
        message,
        buttons: [t("Batal"), t("Lanjutkan")],
        defaultId: 0,
        cancelId: 0,
      })
    ).response === 1
  );
}
function checkSchedules() {
  if (!store.key || quitting || win.isDestroyed()) return;
  void store.schedules
    .tick(
      Date.now(),
      busy,
      (id) => handle({ op: "backup", id }, true),
      () => {
        if (!win.isDestroyed()) win.webContents.send("schedule-changed");
      },
    )
    .catch(() => console.error("Schedule check failed"));
}
async function handle(r: Request|{op:"discover";id:string}, scheduled = false) {
  if (r.op === "list") return store.list();
  if(r.op==="hello"){
    const blob=store.setting("hello")
    if(!blob||store.key)throw Error()
    const epoch=lockEpoch
    await hello(true)
    const key=Buffer.from((await safeStorage.decryptStringAsync(blob)).result,"base64")
    if(key.length!==32||store.key||epoch!==lockEpoch||!store.setting("hello")?.equals(blob)){key.fill(0);throw Error()}
    store.key=key
    setImmediate(checkSchedules)
    return
  }
  if(r.op==="recover"){store.recover(r.code,r.next);return}
  if (r.op === "unlock") {
    store.unlock(r.password);
    setImmediate(checkSchedules);
    return store.list();
  }
  if (r.op === "lock") {
    lockEpoch++
    store.lock();
    return store.list();
  }
  const key = store.requireKey(),
    db = store.db;
  switch (r.op) {
    case "setHello":{
      store.checkPassphrase(r.password)
      if(!r.enabled){db.prepare("DELETE FROM settings WHERE id='hello'").run();return}
      const master=store.setting("master")!
      await hello(false)
      if(!await safeStorage.isAsyncEncryptionAvailable())throw Error("Penyimpanan OS tidak tersedia")
      const wrapped=await safeStorage.encryptStringAsync(key.toString("base64"))
      if(store.key!==key||!master.equals(store.setting("master")!))throw Error()
      db.prepare("INSERT OR REPLACE INTO settings VALUES('hello',?)").run(wrapped)
      return
    }
    case "changePassphrase":return store.changePassphrase(r.password,r.next)
    case "createRecovery":return store.createRecovery(r.password)
    case "identity": {
      const fingerprint = inspectIdentity(r.secret);
      if (
        !(await safeStorage.isAsyncEncryptionAvailable()) ||
        (process.platform === "linux" &&
          safeStorage.getSelectedStorageBackend() === "basic_text")
      )
        throw Error("Penyimpanan OS tidak tersedia");
      const protectedSecret = await safeStorage.encryptStringAsync(
        JSON.stringify(r.secret),
      );
      if (store.key !== key) throw Error("Vault terkunci");
      const identity = {
        id: randomUUID(),
        name: r.name,
        user: r.user,
        fingerprint,
        hasPassword: !!r.secret.password,
      };
      store.addIdentity(identity, protectedSecret);
      return identity;
    }
    case "renameIdentity":
      if (
        !db
          .prepare("UPDATE OR IGNORE identities SET name=? WHERE id=?")
          .run(r.name, r.id).changes
      )
        throw Error("Nama Keychain sudah digunakan");
      return;
    case "removeIdentity":
      return store.removeIdentity(r.id);
    case "profile": {
      const old = store.list().profiles.find((p) => p.id === r.profile.id);
      if (busy.has(r.profile.id))
        throw Error("Profil tidak tersedia atau sibuk");
      if (r.profile.keyPath && r.profile.keyPath !== old?.keyPath)
        throw Error("Private key harus diimpor melalui Keychain");
      if (
        !r.profile.identityId &&
        !r.profile.keyPath &&
        !r.password &&
        (!old ||
          old.identityId ||
          old.keyPath ||
          old.host !== r.profile.host ||
          old.port !== r.profile.port ||
          old.user !== r.profile.user ||
          !db
            .prepare(
              "SELECT 1 FROM profiles WHERE id=? AND credential IS NOT NULL",
            )
            .get(r.profile.id))
      )
        throw Error(
          "Kredensial diperlukan. Masukkan password atau pilih Keychain",
        );
      if (
        r.password &&
        (!(await safeStorage.isAsyncEncryptionAvailable()) ||
          (process.platform === "linux" &&
            safeStorage.getSelectedStorageBackend() === "basic_text"))
      )
        throw Error("Penyimpanan OS tidak tersedia");
      store.profile(
        r.profile,
        r.password
          ? await safeStorage.encryptStringAsync(r.password)
          : undefined,
      );
      return;
    }
    case "schedule":
      if(r.rule&&store.list().services.some(s=>s.id===r.serviceId&&["s3","minio"].includes(s.engine)))throw Error();store.schedules.save(r.serviceId, r.rule);
      return;
    case "addDiscovered":store.addDiscovered(r.profileId,r.services);return;case "service":
      store.service(r.service,r.credentials);
      return;
    case "remove":
      db.transaction(() => {
        db.prepare("DELETE FROM services WHERE id=?").run(r.id);
        db.prepare("DELETE FROM profiles WHERE id=?").run(r.id);
      })();
      return;
    case "read":
      return store.read(r.serviceId, r.stage, r.version);
    case "save":
    case "rollback":
      return store.save(r);
    case "export":
      return seal(Buffer.from(r.raw), r.password, "env:v1").toString("base64");
    case "import":
      return open(
        Buffer.from(r.data, "base64"),
        r.password,
        "env:v1",
      ).toString();
  }
  const { profiles, services, runs } = store.list();
  const run =
    r.op === "restore"
      ? runs.find((x) => x.id === r.id && x.status === "success")
      : undefined;
  const service = services.find(
    (x) => x.id === ("serviceId" in r ? r.serviceId : (run?.serviceId ?? r.id)),
  );
  const p = profiles.find(
    (x) => x.id === (r.op === "probe"||r.op==="discover" ? r.id : service?.profileId),
  );
  if (!p || busy.has(p.id)) throw Error("Profil tidak tersedia atau sibuk");
  busy.add(p.id);
  try {
    const { credential, pin } = db
      .prepare("SELECT credential,pin FROM profiles WHERE id=?")
      .get(p.id) as { credential: Buffer | null; pin: string | null };
    if (!pin && r.op !== "probe")
      throw Error("Jalankan Test SSH terlebih dahulu");
    const password = p.identityId
      ? identitySecret.parse(
          JSON.parse(
            (await safeStorage.decryptStringAsync(store.identity(p.identityId)))
              .result,
          ),
        )
      : credential
        ? (await safeStorage.decryptStringAsync(credential)).result
        : "";
    if (store.key !== key) throw Error("Vault terkunci");
    if (r.op === "probe") {
      try {
        (await connect(p, password, pin ?? "")).end();
        return "OK";
      } catch (e) {
        if (!pin && e instanceof Error && e.message.startsWith("SHA256:")) {
          const fingerprint = e.message;
          if (!(await confirmHost(win, p, fingerprint)) || store.key !== key)
            return "cancelled";
          const result = db
            .prepare(
              "UPDATE profiles SET pin=? WHERE id=? AND data=? AND pin IS NULL",
            )
            .run(fingerprint, p.id, JSON.stringify(p));
          if (!result.changes) throw Error("Profil berubah");
          (await connect(p, password, fingerprint)).end();
          return "OK";
        }
        throw e;
      }
    }
    if(r.op==="discover"){const c=await connect(p,password,pin!);try{const items=await discover(c);if(key!==store.key)throw Error();return items}finally{c.end()}}
if (!service) throw Error("Service tidak ada");
    if (r.op === "backup" || r.op === "restore") {
      if (
        r.op === "restore" &&
        (!run ||
          !(await confirm(
            (language === "en" ? "Overwrite data on " : "Timpa data di ") +
              p.host +
              "?\n" +
              command(service, true),
          )))
      )
        return;
      const id = run?.id ?? randomUUID(),
        file = join(getDir(), id + ".enc");
      if (!run)
        db.prepare(
          "INSERT INTO backup_runs(id,serviceId,status) VALUES(?,?,'running')",
        ).run(id, service.id);
      try {
        const result = await new Promise<{ size: number; hash: string }>(
          (resolve, reject) => {
            const w = new Worker(join(__dirname, "worker.cjs"), {
              workerData: {
                p,
                password,
                pin,
                key,
                file,
                id,
                service,
                hash: run?.hash,
              },
            });
            w.on("message", (m) => {
              if (m.bytes) {
                if (!scheduled && !win.isDestroyed())
                  win.webContents.send("progress", m.bytes);
              } else if (m.result) resolve(m.result);
              else reject(Error());
            })
              .on("error", reject)
              .on("exit", () => reject(Error()));
          },
        );
        if (!run)
          db.prepare(
            "UPDATE backup_runs SET status='success',size=?,hash=? WHERE id=?",
          ).run(result.size, result.hash, id);
        return;
      } catch (e) {
        if (!run)
          db.prepare("UPDATE backup_runs SET status='failed' WHERE id=?").run(
            id,
          );
        throw e;
      }
    }
    const client = await connect(p, password, pin!);
    try {
      if (r.op === "pull") {
        const raw = await pull(client, r.path, r.container);
        return { raw, expected: sha(raw) };
      }
      const current = store.read(r.serviceId, r.stage);
      if (
        !current.version ||
        current.version !== r.version ||
        !current.raw.trim()
      )
        throw Error("Versi tidak valid");
      validate(current.raw, current.example);
      if (
        !(await confirm(
          "Push " +
            r.stage +
            " v" +
            r.version +
            (language === "en" ? " to " : " ke ") +
            p.host +
            ":" +
            r.path +
            "\nReload " +
            r.reload +
            " " +
            r.unit +
            "?",
        ))
      )
        return "Batal";
      if (
        store.key !== key ||
        store.read(r.serviceId, r.stage).version !== r.version
      )
        throw Error("Versi berubah");
      let status = "failed";
      try {
        await exec(
          client,
          pushCommand(r.path, r.expected, sha(current.raw)),
          current.raw,
        );
        status = "written";
        if (r.reload !== "none") {
          try {
            await exec(
              client,
              r.reload === "systemd"
                ? "systemctl restart " + quote(r.unit)
                : 'cd "$(dirname ' +
                    quote(r.path) +
                    ')" && docker compose up -d ' +
                    quote(r.unit),
            );
          } catch {
            return "File tersimpan, reload gagal";
          }
        }
        status = "success";
        return "Push selesai";
      } finally {
        db.prepare(
          "INSERT INTO env_events(service_id,stage,version,operation,status) VALUES(?,?,?,'push',?)",
        ).run(r.serviceId, r.stage, r.version, status);
      }
    } finally {
      client.end();
    }
  } finally {
    busy.delete(p.id);
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(async () => {
    store = new Store(join(getDir(), "vaultpull.db"));
    store.db.exec(
      "UPDATE backup_runs SET status='failed' WHERE status='running'",
    );
    const logo = nativeImage.createFromPath(
      join(__dirname, "ui/vaultpull.png"),
    );
    Menu.setApplicationMenu(null);
    win = new BrowserWindow({
      frame: false,
      backgroundColor: "#090909",
      minHeight: 580,
      icon: logo,
      show: !process.argv.includes("--smoke"),
      width: 1200,
      height: 800,
      minWidth: 850,
      webPreferences: {
        preload: join(__dirname, "preload.cjs"),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    ipcMain.handle("window-control", (event, op: unknown) => {
      if (win.isDestroyed() || event.senderFrame !== win.webContents.mainFrame)
        throw Error("Invalid sender");
      if (op === "id" || op === "en") {
        setLocale(op);
        refreshTray();
      }
      if (op === "close") {
        win.close();
        return;
      }
      if (op === "minimize") win.minimize();
      if (op === "maximize") {
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
      }
      return win.isMaximized();
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    ipcMain.handle("server:discover",async(event,value)=>{
if(win.isDestroyed()||event.senderFrame!==win.webContents.mainFrame)throw Error("Invalid sender")
try{return {items:await handle({op:"discover",id:serverId.parse(value)})}}catch(e){
const reason=e instanceof Error?e.message:""
return {error:["Fingerprint SSH berubah","Jalankan Test SSH terlebih dahulu","Profil tidak tersedia atau sibuk"].includes(reason)?reason:"Pemindaian gagal. Periksa koneksi SSH dan izin Docker."}
}
})
    ipcMain.handle("vault", async (e, data) => {
      if (win.isDestroyed() || e.senderFrame !== win.webContents.mainFrame)
        throw Error("Invalid sender");
      try {
        return { value: await handle(request.parse(data)) };
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        return {
          error:
            /^(Service duplikat|Lengkapi kredensial storage|Kredensial|Nama Keychain|Keychain masih|Private key|Format atau kutip|Key wajib|Key ganda|Versi berubah|Fingerprint SSH berubah|Jalankan Test SSH|Profil tidak tersedia|Penyimpanan OS|Windows Hello|Passphrase baru)/.test(
              message,
            )
              ? message
              : "Operasi gagal. Periksa kredensial, koneksi, izin dan data.",
        };
      }
    });
    await win.loadFile(join(__dirname, "ui/index.html"));
    if (process.argv.includes("--smoke")) {
      const ui = await win.webContents.executeJavaScript(
        "window.vault.call({op:'list'}).then(r=>document.body.innerText.includes('VaultPull') && document.querySelector('.wordmark')?.naturalWidth>0 && Array.isArray(r.value.profiles))",
      );
      const storage =
        (await safeStorage.isAsyncEncryptionAvailable()) &&
        (
          await safeStorage.decryptStringAsync(
            await safeStorage.encryptStringAsync("smoke"),
          )
        ).result === "smoke";
      console.log("VaultPull smoke", ui, storage);
      app.exit(ui && storage ? 0 : 1);
      return;
    }
    tray = new Tray(
      logo
        .crop({ x: 448, y: 280, width: 1152, height: 1152 })
        .resize({ width: 24, height: 24 }),
    );
    tray.setToolTip("VaultPull");
    store.schedules.recover();
    const timer = setInterval(checkSchedules, 5000);
    app.once("before-quit", () => clearInterval(timer));
    refreshTray();
    tray.on("click", () => win.show());
    app.on("second-instance", () => win.show());
    app.on("before-quit", () => {
      quitting = true;
      store.lock();
    });
    win.on("close", (e) => {
      if (!quitting) {
        lockEpoch++
        e.preventDefault();
        store.lock();
        win.hide();
        win.reload();
      }
    });
  });
