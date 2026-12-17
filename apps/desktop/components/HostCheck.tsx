import { useEffect, useState } from "react";
import { Check, Copy, ShieldQuestion, X } from "lucide-react";
import { Button } from "./base";
import { setLocale, t } from "../i18n";
import "./host-check.css";
declare global {
  interface Window {
    hostCheck?: { answer: (accepted: boolean) => void };
  }
}
export function HostCheck() {
  const params = new URLSearchParams(location.search);
  const host = params.get("host") ?? "",
    fingerprint = params.get("fingerprint") ?? "";
  const address =
    (host.includes(":") ? "[" + host + "]" : host) + ":" + params.get("port");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const locale = params.get("language") === "en" ? "en" : "id";
  setLocale(locale);
  useEffect(() => {
    document.documentElement.lang = locale;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") window.hostCheck?.answer(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [locale]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(fingerprint);
      setFailed(false);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="host-heading"
      aria-describedby="host-hint"
      className="hostCheck"
    >
      <div className="hostTitle">
        <ShieldQuestion />
        <h1 id="host-heading">{t("Verifikasi server SSH")}</h1>
        <Button
          aria-label={t("Tutup")}
          onClick={() => window.hostCheck?.answer(false)}
        >
          <X />
        </Button>
      </div>
      <div className="hostBody">
        <div className="endpoint">
          <strong title={params.get("name") ?? ""}>{params.get("name")}</strong>
          <code title={address}>{address}</code>
        </div>
        <p id="host-hint">
          {t(
            "Ini koneksi pertama ke server ini. Cocokkan fingerprint dengan yang ada di konsol VPS sebelum melanjutkan.",
          )}
        </p>
        <div className="hostLabel">
          <span>Fingerprint SSH</span>
          <span role="status">
            {copied ? t("Disalin") : failed ? t("Salin manual") : ""}
          </span>
        </div>
        <div className="digest">
          <code>{fingerprint}</code>
          <Button
            title={t("Salin fingerprint")}
            aria-label={t("Salin fingerprint")}
            onClick={copy}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </div>
      </div>
      <footer>
        <Button autoFocus onClick={() => window.hostCheck?.answer(false)}>
          {t("Batal")}
        </Button>
        <Button
          variant="primary"
          onClick={() => window.hostCheck?.answer(true)}
        >
          {t("Percayai dan hubungkan")}
        </Button>
      </footer>
    </div>
  );
}
