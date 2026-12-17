import { z } from "zod";
import type { Readable } from "node:stream";
export const id = z.uuid();
export const stage = z.enum(["production", "staging", "local"]);
const name = z.string().trim().min(1).max(100);
const token = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/);
const path = z
  .string()
  .regex(/^\/[\w./ -]+$/)
  .refine((s) => !s.split("/").includes(".."));
export const profile = z.object({
  id,
  name,
  host: z.string().regex(/^[\w.:_-]+$/),
  port: z.int().min(1).max(65535),
  user: token,
  keyPath: z.string(),
  identityId: id.optional(),
  provider: z.string(),
});
export const engine=z.enum(["postgres","mysql","mariadb","mongodb","folder","volume","minio","s3"])
export type DiscoveredSource=Exclude<z.infer<typeof engine>,"s3">
export interface DiscoveredEnv {
  project?: string;
  path?: string;
  container?: string;
}
export interface DiscoveredService {
 suggestedName:string;project?:string;source:DiscoveredSource;target:string;deployment:"docker"|"compose"|"bare-metal";containerOrService:string;
 composeDir?:string;composeFile?:string;dbUser?:string;image?:string;status?:string
}
export const storageCredentials=z.object({accessKey:z.string().min(1).max(4096),secretKey:z.string().min(1).max(4096)})
export const service = z.object({
  id,
  profileId: id,
  name,
  project: z.string().trim().max(100).optional(),
  envPath: path.optional(),
  engine,
  target: name,
  mode: z.enum(["bare", "docker", "compose"]),
  container: z.string(),
  dbUser: token.or(z.literal("")),
  endpoint: z.string().max(2048).optional(),
  tunnel: z.boolean().optional(),
  keepLast: z.int().min(1).max(100).optional(),
}).refine(s=>{
 if(s.engine==="s3"||s.engine==="minio"){
 try{const u=new URL(s.endpoint??"");return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==="/"&&/^[\w.-]+$/.test(s.target)}catch{return false}
 }
 if(s.engine==="folder")return s.target.startsWith("/")&&s.target!=="/"&&!s.target.split("/").includes("..")
 if(s.engine==="volume")return /^[\w][\w.-]*$/.test(s.target)
 return (s.mode==="bare"||/^[\w][\w.-]*$/.test(s.container))&&(!!s.dbUser||s.engine==="mongodb")
});
export type Profile = z.infer<typeof profile>;
export type Service = z.infer<typeof service>;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const schedule = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("interval"),
    every: z.int().min(1).max(1440),
    unit: z.enum(["minutes", "hours"]),
    start: time,
  }),
  z.object({
    kind: z.literal("daily"),
    times: z
      .array(time)
      .min(1)
      .max(24)
      .refine((a) => new Set(a).size === a.length),
  }),
  z.object({
    kind: z.literal("weekly"),
    days: z.array(z.int().min(0).max(6)).min(1).max(7),
    times: z
      .array(time)
      .min(1)
      .max(24)
      .refine((a) => new Set(a).size === a.length),
  }),
]);
export type Schedule = z.infer<typeof schedule>;
export type ScheduledJob = {
  serviceId: string;
  rule: Schedule;
  nextAt: number;
  status: "ready" | "running" | "success" | "failed" | "unverified";
};
export interface BackupAdapter {
  backup(s: Service): Promise<Readable>;
  restore(s: Service, data: Readable): Promise<void>;
}
const context = { serviceId: id, stage };
const secret = z.string().max(1024 * 1024);
export const identitySecret = z.object({
  privateKey: secret,
  passphrase: secret,
  password: secret,
});
export type IdentitySecret = z.infer<typeof identitySecret>;
export type Identity = {
  id: string;
  name: string;
  user: string;
  fingerprint: string;
  hasPassword: boolean;
};
const source = { ...context, path, container: token.optional() };
export const request = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({
    op: z.literal("schedule"),
    serviceId: id,
    rule: schedule.nullable(),
  }),
  z.object({ op: z.literal("unlock"), password: z.string().min(12) }),
  z.object({op:z.literal("hello")}),
  z.object({op:z.literal("setHello"),enabled:z.boolean(),password:secret.min(12)}),
  z.object({op:z.literal("changePassphrase"),password:secret.min(12),next:secret.min(12)}),
  z.object({op:z.literal("createRecovery"),password:secret.min(12)}),
  z.object({op:z.literal("recover"),code:z.string().trim().regex(/^VP1-[\w-]{43}$/),next:secret.min(12)}),
  z.object({ op: z.literal("lock") }),
  z.object({ op: z.literal("profile"), profile, password: secret }),
  z.object({
    op: z.literal("identity"),
    name,
    user: token.or(z.literal("")),
    secret: identitySecret,
  }),
  z.object({ op: z.literal("renameIdentity"), id, name }),
  z.object({ op: z.literal("removeIdentity"), id }),
  z.object({ op: z.literal("service"), service,credentials:storageCredentials.optional() }),
  z.object({op:z.literal("addDiscovered"),profileId:id,services:z.array(service).min(1).max(500)}),
  z.object({ op: z.literal("remove"), id }),
  z.object({ op: z.literal("probe"), id }),
  z.object({ op: z.literal("discoverEnv"), id }),
  z.object({
    op: z.literal("read"),
    ...context,
    version: z.int().positive().optional(),
  }),
  z.object({
    op: z.literal("save"),
    ...context,
    base: z.int().nonnegative(),
    raw: secret,
    note: z.string().max(500),
    example: secret,
  }),
  z.object({
    op: z.literal("rollback"),
    ...context,
    base: z.int(),
    version: z.int().positive(),
  }),
  z.object({ op: z.literal("pull"), ...source }),
  z.object({
    op: z.literal("push"),
    ...context,
    path,
    version: z.int().positive(),
    expected: z.string().regex(/^[a-f0-9]{64}$/),
    reload: z.enum(["none", "compose", "systemd"]),
    unit: token,
    confirm: z.literal("PUSH"),
  }),
  z.object({ op: z.literal("backup"), id }),
  z.object({
    op: z.literal("restore"),
    id,
    targetServiceId: id.optional(),
    confirm: z.literal("RESTORE"),
  }),
  z.object({ op: z.literal("deleteRun"), id }),
  z.object({
    op: z.literal("pruneRuns"),
    serviceId: id,
    keep: z.int().min(1).max(100),
  }),
  z.object({
    op: z.literal("export"),
    raw: secret,
    password: z.string().min(12),
  }),
  z.object({
    op: z.literal("import"),
    data: z.string().max(3000000),
    password: z.string().min(12),
  }),
]);
export type Request = z.infer<typeof request>;
export type Run = {
  id: string;
  serviceId: string;
  created: string;
  status: string;
  size: number;
  hash: string;
};
export type Snapshot = {
  schedules: ScheduledJob[];
  identities: Identity[];
  profiles: Profile[];
  services: Service[];
  runs: Run[];
  initialized: boolean;
  recovery:boolean;
  hello:boolean;
  unlocked: boolean;
};
export type Revision = {
  raw: string;
  note: string;
  example: string;
  version: number;
  history: { version: number; created: string }[];
};
