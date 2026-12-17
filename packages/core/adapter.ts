import type { Client, ClientChannel } from "ssh2";
import type { BackupAdapter, Service } from "../protocol";
import { quote } from "./ssh";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
export function command(s: Service, restore = false) {
  const user = quote(s.dbUser),
    target = quote(s.target),
    container = quote(s.container);
  if (s.engine!=="volume" && s.mode !== "bare" && !/^[\w][\w.-]*$/.test(s.container))
    throw Error("Container tidak valid");
  const prefix =
    s.mode === "docker"
      ? "docker exec -i " + container + " "
      : s.mode === "compose"
        ? "docker compose exec -T " + container + " "
        : "";
  switch (s.engine) {
    case "mongodb":{
      if(!/^[\w-]+$/.test(s.target))throw Error("Invalid MongoDB database")
      const auth=s.dbUser?" --username "+user:""
      return prefix+(restore?"mongorestore --archive --gzip --stopOnError --nsInclude "+quote(s.target+".*"):"mongodump --archive --gzip --db "+target)+auth
    }
    case "s3":
    case "minio":throw Error("Object storage adapter unavailable")
    case "postgres":
      return (
        prefix +
        (restore
          ? "pg_restore --exit-on-error --no-owner --no-privileges --single-transaction --clean --if-exists -U " +
            user +
            " -d " +
            target
          : "pg_dump -Fc -U " + user + " -- " + target)
      );
    case "mysql":
    case "mariadb": {
      const bin = s.engine === "mysql" ? "mysql" : "mariadb";
      return (
        prefix +
        (restore ? bin : bin === "mysql" ? "mysqldump" : "mariadb-dump") +
        " -u " +
        user +
        (restore
          ? ""
          : " --single-transaction --routines --triggers --events") +
        " -- " +
        target
      );
    }
    case "folder":
      if (
        !s.target.startsWith("/") ||
        s.target === "/" ||
        s.target.split("/").includes("..")
      )
        throw Error("Folder tidak valid");
      return prefix + "tar -C " + target + (restore ? " -xzf -" : " -czf - .");
    case "volume":
      if (!/^[\w][\w.-]*$/.test(s.target)) throw Error("Volume tidak valid");
      return (
        "docker volume inspect " +
        target +
        " >/dev/null && docker run --rm -i --network none -v " +
        target +
        ":/data" +
        (restore ? "" : ":ro") +
        " alpine:3.22 tar -C /data " +
        (restore ? "-xzf -" : "-czf - .")
      );
  }
}
export class RemoteAdapter implements BackupAdapter {
  constructor(private client: Client) {}
  private async start(cmd: string) {
    return new Promise<{ ch: ClientChannel; done: Promise<void> }>(
      (ready, fail) => {
        this.client.exec(cmd, (err, ch) => {
          if (err) return fail(err);
          ch.stderr.resume();
          let status = -1;
          const done = new Promise<void>((resolve, reject) =>
            ch
              .on("exit", (n: number) => (status = n))
              .on("error", reject)
              .on("close", () =>
                status === 0
                  ? resolve()
                  : reject(Error("Perintah remote gagal")),
              ),
          );
          done.catch(() => {});
          ready({ ch, done });
        });
      },
    );
  }
  async backup(s: Service) {
    const { ch, done } = await this.start(command(s));
    ch.end();
    return Readable.from(
      (async function* () {
        for await (const b of ch) yield b;
        await done;
      })(),
    );
  }
  async restore(s: Service, data: Readable) {
    const { ch, done } = await this.start(command(s, true));
    ch.resume();
    await Promise.all([pipeline(data, ch), done]);
  }
}
