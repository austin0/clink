import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ buttons
type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger";
type Size = "sm" | "md" | "lg" | "icon" | "icon-sm";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg border border-transparent hover:brightness-110",
  secondary: "bg-surface-2 text-fg border border-border hover:bg-surface-3 hover:border-border-strong",
  outline: "bg-transparent text-fg border border-border hover:bg-surface-2",
  ghost: "bg-transparent text-fg-muted border border-transparent hover:text-fg hover:bg-surface-2",
  danger: "bg-danger-soft text-danger border border-transparent hover:border-danger/40",
};

const SIZES: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[12.5px] gap-1.5 rounded-md [&_svg]:size-3.5",
  md: "h-8 px-3 text-[13px] gap-2 rounded-md [&_svg]:size-4",
  lg: "h-10 px-4 text-[14px] gap-2 rounded-lg [&_svg]:size-4",
  icon: "size-8 rounded-md [&_svg]:size-4",
  "icon-sm": "size-7 rounded-md [&_svg]:size-3.5",
};

export function Button({
  variant = "secondary",
  size = "md",
  busy,
  icon,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; busy?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        "inline-flex shrink-0 cursor-pointer select-none items-center justify-center whitespace-nowrap font-medium",
        "transition-[background,filter,border-color,color] duration-150 disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {busy ? <Loader2 className="animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------- layout
export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 flex items-center gap-1.5 text-[12px] text-fg-subtle [&_svg]:size-3.5">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[13px] text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, description, actions, children, className, bodyClassName }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cx("rounded-xl border border-border bg-surface", className)}>
      {(title || actions) && (
        <header className="flex min-h-12 items-center justify-between gap-3 border-b border-border px-4 py-2.5">
          <div className="min-w-0">
            <h2 className="text-[14px] font-medium">{title}</h2>
            {description && <p className="mt-0.5 text-[12.5px] text-fg-muted">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/** A label / value line inside a Panel, as in mailroom's settings. */
export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-4">
      <dt className="w-40 shrink-0 text-[12.5px] text-fg-muted">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">{children}</dd>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("inline-flex rounded-lg border border-border bg-bg-subtle p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[12.5px] font-medium text-fg-muted transition-colors hover:text-fg aria-checked:bg-surface-3 aria-checked:text-fg aria-checked:shadow-sm [&_svg]:size-3.5"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------- inputs
export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...rest}
      className={cx(
        "h-9 w-full rounded-md border border-border bg-bg-subtle px-3 text-[13px] text-fg placeholder:text-fg-subtle",
        "transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring",
        className,
      )}
    />
  );
}

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[12.5px] font-medium text-fg-muted">
      {children}
    </label>
  );
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors",
        checked ? "border-transparent bg-accent" : "border-border-strong bg-surface-3",
        disabled && "pointer-events-none opacity-50",
      )}
    >
      <span className={cx("inline-block size-3.5 rounded-full shadow transition-transform", checked ? "translate-x-[17px] bg-accent-fg" : "translate-x-[2px] bg-fg-muted")} />
    </button>
  );
}

// ---------------------------------------------------------------- feedback
type Tone = "neutral" | "accent" | "live" | "success" | "warning" | "danger";
const TONES: Record<Tone, string> = {
  neutral: "bg-surface-3 text-fg-muted",
  accent: "bg-accent-soft text-accent",
  live: "bg-live-soft text-live",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-medium [&_svg]:size-3", TONES[tone], className)}>{children}</span>;
}

/** A small coloured dot, optionally pulsing, for "awake", "online", "live". */
export function Dot({ tone = "neutral", pulse }: { tone?: "neutral" | "success" | "live" | "warning"; pulse?: boolean }) {
  const colour = { neutral: "bg-fg-subtle", success: "bg-success", live: "bg-live", warning: "bg-warning" }[tone];
  return (
    <span className="relative inline-flex size-2 shrink-0">
      {pulse && <span className={cx("absolute inline-flex size-full animate-ping rounded-full opacity-60", colour)} />}
      <span className={cx("relative inline-flex size-2 rounded-full", colour)} />
    </span>
  );
}

export function Notice({ tone = "danger", children }: { tone?: "danger" | "warning" | "accent"; children: ReactNode }) {
  const tones = {
    danger: "border-danger/30 bg-danger-soft text-danger",
    warning: "border-warning/30 bg-warning-soft text-warning",
    accent: "border-accent/30 bg-accent-soft text-accent",
  };
  return <div className={cx("rounded-lg border px-3 py-2 text-[13px]", tones[tone])}>{children}</div>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("size-4 animate-spin text-fg-subtle", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-shimmer rounded-md bg-surface-3", className)} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <code className="rounded border border-border bg-surface-2 px-1 py-px font-mono text-[11.5px] text-fg">{children}</code>;
}

// ------------------------------------------------------------------- brand
/** clink mark, in mailroom's style: an outlined camera on a tile with one lit "recording" dot. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cx("size-7 shrink-0", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--surface-3)" />
      <g fill="none" stroke="var(--fg-muted)" strokeWidth="1.6">
        <rect x="6" y="10" width="15" height="12" rx="2.5" />
        <path d="M21 14.2l5-2.7v9l-5-2.7" strokeLinejoin="round" />
        <circle cx="13.5" cy="16" r="3" />
      </g>
      <circle cx="9.6" cy="13.2" r="1.5" fill="var(--accent)" />
    </svg>
  );
}

export function Wordmark({ className, large }: { className?: string; large?: boolean }) {
  return (
    <span className={cx("flex items-center gap-2", className)}>
      <Logo className={large ? "size-9" : undefined} />
      <span className={cx("font-semibold tracking-tight", large ? "text-[20px]" : "text-[15px]")}>clink</span>
    </span>
  );
}

// ------------------------------------------------------------------ format
export function timeAgo(iso: string | number | null | undefined): string | null {
  if (!iso) return null;
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
