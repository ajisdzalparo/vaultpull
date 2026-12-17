import Database from "better-sqlite3";
import { Schedules } from "./schedules";
import { randomBytes } from "node:crypto";
import type {
  Identity,
  Request,
  Revision,
  Snapshot,
  Service,
  Profile,
  Run,
} from "../protocol";
import { encrypt, decrypt, seal, open,rotate } from "./crypto";
import { validate } from "./env";
export class Store {
  schedules: Schedules;
  db: Database.Database;
  key?: Buffer;
  constructor(file: string) {
    this.db = new Database(file);
    this.db.pragma("foreign_keys = ON");
    this.db.exec(`
CREATE TABLE IF NOT EXISTS settings(id TEXT PRIMARY KEY,value BLOB);
CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,data TEXT NOT NULL,credential BLOB,pin TEXT);
CREATE TABLE IF NOT EXISTS identities(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE COLLATE NOCASE,user TEXT NOT NULL,fingerprint TEXT NOT NULL,has_password INTEGER NOT NULL,sealed BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS services(id TEXT PRIMARY KEY,profileId TEXT NOT NULL REFERENCES profiles(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS env_revisions(service_id TEXT REFERENCES services(id),stage TEXT,version INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP,sealed BLOB NOT NULL,PRIMARY KEY(service_id,stage,version));
CREATE TABLE IF NOT EXISTS env_events(id INTEGER PRIMARY KEY,service_id TEXT REFERENCES services(id),stage TEXT,version INTEGER,operation TEXT,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS backup_runs(id TEXT PRIMARY KEY,serviceId TEXT REFERENCES services(id),created TEXT DEFAULT CURRENT_TIMESTAMP,status TEXT,size INTEGER DEFAULT 0,hash TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS destinations(id TEXT PRIMARY KEY,type TEXT,path TEXT,object_lock_mode TEXT,status TEXT);
CREATE TABLE IF NOT EXISTS verification_drills(id TEXT PRIMARY KEY,backup_run_id TEXT REFERENCES backup_runs(id),drill_type TEXT,status TEXT,rto_seconds REAL,smoke_check_log TEXT,verified_at TEXT);
CREATE TABLE IF NOT EXISTS object_credentials(serviceId TEXT PRIMARY KEY REFERENCES services(id) ON DELETE CASCADE,sealed BLOB NOT NULL); PRAGMA user_version=4;`);
    this.schedules = new Schedules(this.db);
  }
  unlock(pass: string) {
    const saved = this.db
      .prepare("SELECT value FROM settings WHERE id='master'")
      .pluck()
      .get() as Buffer | undefined;
    this.lock();
    if (saved) this.key = open(saved, pass, "vaultpull:v1");
    else {
      const key = randomBytes(32);
      this.db
        .prepare("INSERT INTO settings VALUES('master',?)")
        .run(seal(key, pass, "vaultpull:v1"));
      this.key = key;
    }
  }
  setting(id:string){
    return this.db.prepare("SELECT value FROM settings WHERE id=?").pluck().get(id) as Buffer|undefined
  }
  checkPassphrase(password:string){
    const copy=open(this.setting("master")!,password,"vaultpull:v1")
    try{if(!this.requireKey().equals(copy))throw Error("Invalid key")}finally{copy.fill(0)}
  }
  changePassphrase(password:string,next:string){
    this.requireKey()
    if(next.length<12||next===password)throw Error("Passphrase baru harus berbeda")
    const wrapped=rotate(this.setting("master")!,password,next,"vaultpull:v1")
    this.db.transaction(()=>{
      this.db.prepare("UPDATE settings SET value=? WHERE id='master'").run(wrapped)
      this.db.prepare("DELETE FROM settings WHERE id='hello'").run()
    }).immediate()
  }
  createRecovery(password:string){
    this.checkPassphrase(password)
    const code="VP1-"+randomBytes(32).toString("base64url")
    const sealed=seal(this.requireKey(),code,"recovery:v1")
    this.db.prepare("INSERT OR REPLACE INTO settings VALUES('recovery',?)").run(sealed)
    return code
  }
  recover(code:string,next:string){
    if(next.length<12||this.key)throw Error("Invalid reset")
    const key=open(this.setting("recovery")!,code,"recovery:v1")
    try{
      const wrapped=seal(key,next,"vaultpull:v1")
      this.db.transaction(()=>{
        this.db.prepare("UPDATE settings SET value=? WHERE id='master'").run(wrapped)
        this.db.prepare("DELETE FROM settings WHERE id IN ('hello','recovery')").run()
      }).immediate()
    }finally{key.fill(0)}
  }
  lock() {
    this.key?.fill(0);
    this.key = undefined;
  }
  requireKey() {
    if (!this.key) throw Error("Vault terkunci");
    return this.key;
  }
  list(): Snapshot {
    const rows = (table: "services" | "profiles") =>
      this.db
        .prepare("SELECT data FROM " + table)
        .pluck()
        .all()
        .map((x) => JSON.parse(String(x)));
    return {
      identities: this.key
        ? (
            this.db
              .prepare(
                "SELECT id,name,user,fingerprint,has_password AS hasPassword FROM identities ORDER BY name COLLATE NOCASE",
              )
              .all() as Identity[]
          ).map((i) => ({ ...i, hasPassword: !!i.hasPassword }))
        : [],
      profiles: rows("profiles"),
      schedules: this.schedules.list(),
      services: rows("services"),
      runs: this.db
        .prepare("SELECT * FROM backup_runs ORDER BY rowid DESC")
        .all() as Run[],
      initialized: !!this.db
        .prepare("SELECT 1 FROM settings WHERE id=?")
        .get("master"),
      unlocked: !!this.key,
      recovery:!!this.setting("recovery"),
      hello:!!this.setting("hello"),
    };
  }
  addIdentity(i: Identity, protectedSecret: Buffer) {
    const sealed = encrypt(
      protectedSecret,
      this.requireKey(),
      "identity:" + i.id,
    );
    if (
      !this.db
        .prepare("INSERT OR IGNORE INTO identities VALUES(?,?,?,?,?,?)")
        .run(i.id, i.name, i.user, i.fingerprint, Number(i.hasPassword), sealed)
        .changes
    )
      throw Error("Nama Keychain sudah digunakan");
  }
  identity(id: string) {
    const key = this.requireKey();
    const sealed = this.db
      .prepare("SELECT sealed FROM identities WHERE id=?")
      .pluck()
      .get(id) as Buffer | undefined;
    if (!sealed) throw Error("Kredensial tidak ditemukan");
    return decrypt(sealed, key, "identity:" + id);
  }
  removeIdentity(id: string) {
    this.requireKey();
    if (this.list().profiles.some((p) => p.identityId === id))
      throw Error("Keychain masih dipakai profil VPS");
    this.db.prepare("DELETE FROM identities WHERE id=?").run(id);
  }
  profile(p: Profile, credential?: Buffer) {
    if (
      p.identityId &&
      (credential ||
        p.keyPath ||
        !this.list().identities.some((i) => i.id === p.identityId))
    )
      throw Error("Kredensial tidak valid");
    const old = this.list().profiles.find((x) => x.id === p.id);
    const reset =
      old &&
      (old.host !== p.host || old.port !== p.port || old.user !== p.user);
    this.db
      .prepare(
        "INSERT INTO profiles VALUES(?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET data=excluded.data,credential=CASE WHEN ? THEN excluded.credential ELSE coalesce(excluded.credential,credential) END,pin=CASE WHEN ? THEN NULL ELSE pin END",
      )
      .run(
        p.id,
        JSON.stringify(p),
        credential ?? null,
        Number(!!reset || !!p.keyPath || !!p.identityId),
        Number(!!reset),
      );
  }
  addDiscovered(profileId:string,services:Service[]){
this.db.transaction(()=>{
 const existing=this.list().services
 for(const s of services){
 if(s.profileId!==profileId||s.engine==="s3"||s.engine==="minio"||existing.some(x=>x.id===s.id||x.profileId===profileId&&x.engine===s.engine&&x.mode===s.mode&&x.target===s.target&&x.container===s.container))throw Error("Service duplikat")
 this.service(s);existing.push(s)
 }
}).immediate()
}
service(s: Service,credentials?:{accessKey:string;secretKey:string}) {
this.db.transaction(()=>{
const object=s.engine==="minio"||s.engine==="s3"
if(object&&!credentials){
const old=this.list().services.find(v=>v.id===s.id)
if(old?.endpoint!==s.endpoint||old?.tunnel!==s.tunnel||!this.db.prepare("SELECT 1 FROM object_credentials WHERE serviceId=?").get(s.id))throw Error("Lengkapi kredensial storage")
}

    if (
      !this.db
        .prepare(
          "INSERT INTO services VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data WHERE profileId=excluded.profileId",
        )
        .run(s.id, s.profileId, JSON.stringify(s)).changes
    )
      throw Error("Profil berbeda");
if(object&&credentials)this.db.prepare("INSERT OR REPLACE INTO object_credentials VALUES(?,?)").run(s.id,encrypt(Buffer.from(JSON.stringify(credentials)),this.requireKey(),"s3:"+s.id));if(!object)this.db.prepare("DELETE FROM object_credentials WHERE serviceId=?").run(s.id);else this.schedules.save(s.id,null);}).immediate()
  }
  read(serviceId: string, stage: string, version?: number): Revision {
    const key = this.requireKey();
    const history = this.db
      .prepare(
        "SELECT version,created_at AS created FROM env_revisions WHERE service_id=? AND stage=? ORDER BY version DESC",
      )
      .all(serviceId, stage) as Revision["history"];
    const v = version ?? history[0]?.version;
    if (!v) return { history, raw: "", note: "", example: "", version: 0 };
    const data = this.db
      .prepare(
        "SELECT sealed FROM env_revisions WHERE service_id=? AND stage=? AND version=?",
      )
      .pluck()
      .get(serviceId, stage, v) as Buffer;
    return {
      ...JSON.parse(
        decrypt(data, key, [serviceId, stage, v].join(":")).toString(),
      ),
      version: v,
      history,
    };
  }
  save(r: Extract<Request, { op: "save" | "rollback" }>) {
    return this.db
      .transaction(() => {
        const { serviceId, stage, base } = r,
          current = this.read(serviceId, stage);
        if (base !== current.version) throw Error("Versi berubah. Muat ulang.");
        const { raw, note, example } =
          r.op === "save"
            ? r
            : {
                ...this.read(serviceId, stage, r.version),
                note: "Rollback v" + r.version,
                example: current.example,
              };
        validate(raw, example);
        const data = encrypt(
          Buffer.from(JSON.stringify({ raw, note, example })),
          this.requireKey(),
          [serviceId, stage, base + 1].join(":"),
        );
        this.db
          .prepare(
            "INSERT INTO env_revisions(service_id,stage,version,sealed) VALUES(?,?,?,?)",
          )
          .run(serviceId, stage, base + 1, data);
        return this.read(serviceId, stage);
      })
      .immediate();
  }
}
