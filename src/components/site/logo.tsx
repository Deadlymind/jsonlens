import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7 shrink-0", className)}>
      <rect width="32" height="32" rx="9" className="fill-brand" />
      <g className="stroke-brand-foreground" fill="none" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 8.5c-2.3 0-3.2 1-3.2 3v2c0 1.5-.7 2.5-2.1 2.5 1.4 0 2.1 1 2.1 2.5v2c0 2 .9 3 3.2 3" />
        <path d="M20 8.5c2.3 0 3.2 1 3.2 3v2c0 1.5.7 2.5 2.1 2.5-1.4 0-2.1 1-2.1 2.5v2c0 2-.9 3-3.2 3" />
        <circle cx="16" cy="16" r="2.4" strokeWidth="2" />
      </g>
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <Link translate="no" href="/" className={cn("flex items-center gap-2 font-semibold tracking-tight", className)}>
      <LogoMark />
      <span className="text-[15px]">
        JSON<span className="text-brand">Lens</span>
      </span>
    </Link>
  );
}
