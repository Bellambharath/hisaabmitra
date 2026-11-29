import type { ReactNode } from "react";

const TONES = {
  green: "bg-emerald-100 text-emerald-800",
  red: "bg-red-100 text-red-800",
  amber: "bg-amber-100 text-amber-900",
  blue: "bg-sky-100 text-sky-800",
  grey: "bg-zinc-100 text-zinc-600",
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
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold text-zinc-900">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone = "grey" }: { label: string; value: string; hint?: string; tone?: Tone }) {
  const ring = { green: "border-emerald-200", red: "border-red-200", amber: "border-amber-200", blue: "border-sky-200", grey: "border-zinc-200", violet: "border-violet-200" }[tone];
  return (
    <div className={`rounded-2xl border bg-white p-3 ${ring}`}>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-zinc-900">{value}</p>
      {hint && <p className="text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

export function Button({ children, onClick, tone = "primary", disabled, small }: { children: ReactNode; onClick?: () => void; tone?: "primary" | "ghost" | "danger"; disabled?: boolean; small?: boolean }) {
  const cls = {
    primary: "bg-emerald-700 text-white hover:bg-emerald-800",
    ghost: "border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50",
    danger: "border border-red-300 bg-white text-red-700 hover:bg-red-50",
  }[tone];
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`rounded-xl ${small ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm"} font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${cls}`}>
      {children}
    </button>
  );
}
