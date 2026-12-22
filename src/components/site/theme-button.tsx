"use client";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

/** Light or dark. Until somebody presses it, the page follows the device. */
export function ThemeButton() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button type="button" className="icon-btn" aria-label="Change theme" title="Change theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      <Sun className="sun" size={20} aria-hidden="true" />
      <Moon className="moon" size={20} aria-hidden="true" />
    </button>
  );
}
