import { BrowserWindow, ipcMain, type IpcMainEvent } from "electron";
import { join } from "node:path";
import type { Profile } from "../../packages/protocol";
import { language } from "./i18n";

// Only the isolated confirmation window may accept the host key observed by main.
export function confirmHost(
  parent: BrowserWindow,
  profile: Profile,
  fingerprint: string,
): Promise<boolean> {
  const modal = new BrowserWindow({
    parent,
    modal: true,
    frame: false,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    useContentSize: true,
    width: 536,
    height: 356,
    backgroundColor: "#101010",
    title: "VaultPull · SSH",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: join(__dirname, "preload.cjs"),
      additionalArguments: ["--vaultpull-host-check"],
    },
  });
  modal.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  modal.webContents.on("will-navigate", (event) => event.preventDefault());
  return new Promise((resolve) => {
    let accepted = false;
    function cancel() {
      if (!modal.isDestroyed()) modal.destroy();
    }
    function answer(event: IpcMainEvent, allow: unknown) {
      if (
        modal.isDestroyed() ||
        event.sender !== modal.webContents ||
        event.senderFrame !== modal.webContents.mainFrame
      )
        return;
      accepted = allow === true && modal.isVisible() && modal.isFocused();
      cancel();
    }
    ipcMain.on("ssh-host-answer", answer);
    modal.once("closed", () => {
      ipcMain.removeListener("ssh-host-answer", answer);
      parent.removeListener("hide", cancel);
      parent.webContents.removeListener("did-start-loading", cancel);
      resolve(accepted);
    });
    parent.once("hide", cancel);
    parent.webContents.once("did-start-loading", cancel);
    modal.webContents.once("render-process-gone", cancel);
    modal.once("ready-to-show", () => {
      if (!modal.isDestroyed()) modal.show();
    });
    void modal
      .loadFile(join(__dirname, "ui/index.html"), {
        query: {
          name: profile.name,
          host: profile.host,
          port: String(profile.port),
          fingerprint,
          language,
        },
      })
      .catch(cancel);
  });
}
