import type { ReactNode } from "react";

export default function PageIntro({
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="!mb-4 rounded-3xl border !border-white/10 bg-[#1b231c] !p-5 text-white sm:!p-6">
      <p className="!mb-2 text-xs font-bold uppercase tracking-[0.16em] text-[#ffb47c]">{eyebrow}</p>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="mb-0 text-3xl font-bold tracking-tight text-white">{title}</h1>
          <p className="mb-0 mt-1 text-sm leading-6 text-[#b5c0b1]">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

export const introActionClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border !border-white/15 !px-4 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300";
