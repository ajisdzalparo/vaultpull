import type { Request } from "../../packages/protocol";
declare global {
  interface Window {
    vault: {discover:(serverId:string)=>Promise<{items?:import("../../packages/protocol").DiscoveredService[],error?:string}>;
      scheduleChanged: (cb: () => void) => void;
      control: (
        op: "id" | "en" | "state" | "minimize" | "maximize" | "close",
      ) => Promise<boolean>;
      call: (r: Request) => Promise<{ value: unknown; error?: string }>;
      progress: (cb: (bytes: number) => void) => void;
    };
  }
}
export async function call<T = void>(r: Request) {
  const { value, error } = await window.vault.call(r);
  if (error) throw Error(error);
  return value as T;
}
