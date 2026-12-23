"use client";
import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { LanguageMenu } from "@/app/language";
import { DesignSwitch } from "@/design/DesignSwitch";
import { LoadoutButton } from "@/kit";
import { pages, site } from "@/lib/site";
import { ThemeButton } from "./theme-button";

export function Header() {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  return (
    <header className="top">
      <a className="skip" href="#content">
        Skip to the content
      </a>
      <Link href="/" className="brand">
        <img src="/kit/icons/jsonlens.svg" alt="" width={34} height={34} />
        <span translate="no">{site.name}</span>
      </Link>
      <nav
        ref={nav}
        id="pages"
        popover="auto"
        className="pages"
        aria-label="Pages"
        onClick={() => {
          if (nav.current?.matches(":popover-open")) nav.current.hidePopover();
        }}
      >
        {pages.map(({ href, title }) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
            {title}
          </Link>
        ))}
        <DesignSwitch here="new" row className="pages-design" />
      </nav>
      <div className="tools">
        <DesignSwitch here="new" />
        <LanguageMenu />
        <ThemeButton />
        <button type="button" className="icon-btn pages-button" popoverTarget="pages" aria-label="Open menu" title="Menu">
          <Menu size={22} aria-hidden="true" />
        </button>
        <LoadoutButton />
      </div>
    </header>
  );
}
