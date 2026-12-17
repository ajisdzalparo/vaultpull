import { contextBridge, ipcRenderer } from "electron";
if (process.argv.includes("--vaultpull-host-check"))
  contextBridge.exposeInMainWorld("hostCheck", {
    answer: (accepted: boolean) =>
      ipcRenderer.send("ssh-host-answer", accepted),
  });
else
  contextBridge.exposeInMainWorld("vault", {
    scheduleChanged: (cb: () => void) =>
      ipcRenderer.on("schedule-changed", () => cb()),
    discover:(serverId:string)=>ipcRenderer.invoke("server:discover",serverId),control: (op: string) => ipcRenderer.invoke("window-control", op),
    call: (r: unknown) => ipcRenderer.invoke("vault", r),
    progress: (cb: (bytes: number) => void) =>
      ipcRenderer.on("progress", (_, bytes) => cb(bytes)),
  });
