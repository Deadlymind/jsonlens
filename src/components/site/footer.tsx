import Link from "next/link";
import { site } from "@/lib/site";

export function Footer() {
  return (
    <footer className="bottom">
      <p>Your JSON stays on your device.</p>
      <ul>
        <li>
          <Link href="/privacy/">Privacy</Link>
        </li>
        <li>
          <Link href="/faq/">FAQ</Link>
        </li>
        <li>
          <a href={site.source}>Source on GitHub</a>
        </li>
        <li>
          <a href={site.loadout} translate="no">
            Loadout
          </a>
        </li>
      </ul>
    </footer>
  );
}
