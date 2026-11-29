import type { ReactNode } from "react";

const TONES = {
  green: "bg-emerald-100 text-emerald-800",
  red: "bg-red-100 text-red-800",
  amber: "bg-amber-100 text-amber-900",
  blue: "bg-sky-100 text-sky-800",
  grey: "bg-zinc-100 text-zinc-700",
  violet: "bg-violet-100 text-violet-800",
} as const;
export type Tone = keyof typeof TONES;

export function Chip({ tone = "grey", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}

export function Card({ title, children, action }: { title?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold text-zinc-900">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** Hindi sub-label (Devanagari renders with the phone's own font). */
export function Hi({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span lang="hi" className={`block text-[11px] leading-tight ${className}`}>{children}</span>;
}

export function Stat({ label, labelHi, value, hint, tone = "grey" }: { label: string; labelHi?: string; value: string; hint?: ReactNode; tone?: Tone }) {
  const ring = { green: "border-emerald-200", red: "border-red-200", amber: "border-amber-200", blue: "border-sky-200", grey: "border-zinc-200", violet: "border-violet-200" }[tone];
  return (
    <div className={`rounded-2xl border bg-white p-3 ${ring}`}>
      <p className="text-xs text-zinc-600">{label}</p>
      {labelHi && <Hi className="text-zinc-500">{labelHi}</Hi>}
      <p className="mt-0.5 text-lg font-bold text-zinc-900">{value}</p>
      {hint && <p className="text-xs text-zinc-600">{hint}</p>}
    </div>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} />;
}

const BUTTON_TONES = {
  primary: "bg-emerald-700 text-white hover:bg-emerald-800",
  ghost: "border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50",
  danger: "border border-red-300 bg-white text-red-700 hover:bg-red-50",
} as const;

/** Full-size buttons are at least 44 px tall (phone tap target); `small` is for secondary actions only. */
export function Button({ children, onClick, tone = "primary", disabled, small, className = "" }: { children: ReactNode; onClick?: () => void; tone?: keyof typeof BUTTON_TONES; disabled?: boolean; small?: boolean; className?: string }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-xl ${small ? "min-h-9 px-3 py-1 text-xs" : "min-h-11 px-4 py-2 text-sm"} font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_TONES[tone]} ${className}`}>
      {children}
    </button>
  );
}

/** Classes for an <a> styled like a full-size Button. */
export const linkButton = (tone: keyof typeof BUTTON_TONES = "primary") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${BUTTON_TONES[tone]}`;
