"use client";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { Kit } from "@/kit";
import { pages } from "@/lib/site";

const all = [{ href: "/", title: "Home" }, ...pages];

/** Theme, messages, command palette, shortcuts and the launcher, for every page. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" disableTransitionOnChange>
      {children}
      <Kit app="jsonlens" pages={all} />
    </ThemeProvider>
  );
}
