import { useState, useEffect } from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { t, language, setLocale } from "../i18n";
import { Button } from "./base";
declare const __APP_VERSION__: string;
export function Title({ label }: { label: string }) {
  const [max, set] = useState(false);
  useEffect(() => {
    const sync = () => window.vault.control("state").then(set);
    void sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  return (
    <div className="titlebar">
      <div className="brand">
        <span className="mark">
          <img src="./vaultpull.png" alt="" />
        </span>
        VaultPull
        <small className="version">v{__APP_VERSION__}</small>
      </div>
      <div className="crumb">{t(label)}</div>
      <Button
        className="lang"
        aria-label="Bahasa / Language"
        onClick={() => {
          const next = language === "id" ? "en" : "id";
          localStorage.setItem("locale", next);
          setLocale(next);
          window.dispatchEvent(new Event("locale"));
        }}
      >
        {language === "id" ? (
          <>
            <b>ID</b> / EN
          </>
        ) : (
          <>
            ID / <b>EN</b>
          </>
        )}
      </Button>
      <Button
        aria-label="Minimize"
        title="Minimize"
        onClick={() => window.vault.control("minimize")}
      >
        <Minus />
      </Button>
      <Button
        aria-label={max ? "Restore" : "Maximize"}
        title={max ? "Restore" : "Maximize"}
        onClick={() => window.vault.control("maximize").then(set)}
      >
        {max ? <Copy /> : <Square />}
      </Button>
      <Button
        aria-label="Close"
        title={t("Tutup ke tray dan kunci vault")}
        onClick={() => window.vault.control("close")}
      >
        <X />
      </Button>
    </div>
  );
}
