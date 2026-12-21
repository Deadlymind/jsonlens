import { LanguageMenu } from "./language";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/site/logo";

export const metadata = {
  title: { absolute: "Page not found · JSONLens" },
  robots: { index: false },
};
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-5 px-4 py-24 text-center">
      <LogoMark className="size-10" />
      <div>
        <p className="text-sm font-medium text-brand">404</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">
          This page could not be found
        </h1>
        <p className="mt-2 text-muted-foreground">
          The link may be broken, or the page may have moved.
        </p>
      </div>
      <div className="flex gap-3">
        <Button asChild variant="outline">
          <Link href="/">Home</Link>
        </Button>
        <Button asChild>
          <Link href="/viewer/">Open the viewer</Link>
        </Button>
      </div>
      <div className="ld-missing">
        <LanguageMenu />
      </div>
    </main>
  );
}
