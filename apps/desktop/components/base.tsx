import {
  useEffect,
  useState,
  useId,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Eye, EyeOff } from "lucide-react";
import { t } from "../i18n";
import "./base.css";

function classes(...names: (string | undefined)[]) {
  return names.filter(Boolean).join(" ");
}
type ButtonProps = ComponentProps<"button"> & {
  variant?: "default" | "primary" | "danger" | "link";
  loading?: boolean;
};
export function Button({
  type = "button",
  variant = "default",
  disabled,
  loading,
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      className={classes("button", variant, className)}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    />
  );
}
export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input {...props} className={classes("control", className)} />;
}
export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select {...props} className={classes("control", className)} />;
}
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      spellCheck={false}
      {...props}
      className={classes("control", className)}
    />
  );
}
export function Field({ className, ...props }: ComponentProps<"label">) {
  return <label {...props} className={classes("field", className)} />;
}
export function PasswordField({
  label,
  ...props
}: Omit<ComponentProps<"input">, "type"> & { label: string }) {
  const id = useId();
  const [visible, reveal] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const hide = () => reveal(false);
    const timer = setTimeout(hide, 30000);
    window.addEventListener("blur", hide);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("blur", hide);
    };
  }, [visible]);
  return (
    <div>
      <Field htmlFor={id}>{label}</Field>
      <span className="passwordField">
        <Input
          id={id}
          autoComplete="new-password"
          {...props}
          type={visible ? "text" : "password"}
        />
        <Button
          aria-label={visible ? t("Sembunyikan") : t("Tampilkan")}
          aria-pressed={visible}
          onClick={() => reveal(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </Button>
      </span>
    </div>
  );
}
export function Panel({ className, ...props }: ComponentProps<"section">) {
  return <section {...props} className={classes("panel", className)} />;
}
export function FormPanel({ className, ...props }: ComponentProps<"form">) {
  return (
    <form
      autoComplete="off"
      {...props}
      className={classes("panel", className)}
    />
  );
}
export function Toolbar({ className, ...props }: ComponentProps<"header">) {
  return <header {...props} className={classes("toolbar", className)} />;
}
export function StatusMessage({ children }: { children?: ReactNode }) {
  return (
    <output role="status" aria-live="polite">
      {children}
    </output>
  );
}
export function StatCard({
  label,
  value,
  caption,
  icon,
}: {
  label: string;
  value: ReactNode;
  caption: string;
  icon: ReactNode;
}) {
  return (
    <Panel>
      <div>
        {label}
        {icon}
      </div>
      <strong>{value}</strong>
      <small>{caption}</small>
    </Panel>
  );
}
