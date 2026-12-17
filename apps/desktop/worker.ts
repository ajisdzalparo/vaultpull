import { parentPort, workerData } from "node:worker_threads";
import { archive, verify, stream } from "../../packages/core/archive";
import { RemoteAdapter } from "../../packages/core/adapter";
import { connect } from "../../packages/core/ssh";
async function run() {
  const { p, password, pin, file, id, service, hash } = workerData,
    key = Buffer.from(workerData.key);
  if (hash) await verify(file, key, id, hash);
  const client = await connect(p, password, pin);
  try {
    const a = new RemoteAdapter(client);
    if (hash) {
      await a.restore(service, await stream(file, key, id));
      return { restored: true };
    }
    let last = 0;
    return await archive(await a.backup(service), file, key, id, (n) => {
      if (Date.now() - last > 300) {
        last = Date.now();
        parentPort?.postMessage({ bytes: n });
      }
    });
  } finally {
    client.end();
    key.fill(0);
  }
}
run()
  .then((result) => parentPort?.postMessage({ result }))
  .catch(() => parentPort?.postMessage({ failed: true }));
