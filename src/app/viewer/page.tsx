import type { Metadata } from "next";
import { Header } from "@/components/site/header";
import { Viewer } from "@/components/viewer/viewer";
import "@/styles/map.css";
import "@/styles/lens.css";
import "@/styles/viewer.css";

export const metadata: Metadata = {
  title: "Viewer",
  description: "Open a JSON document and work on it as text, tree, table and map. Search, mend, compare, convert and check it, all in the browser.",
  alternates: { canonical: "/viewer/" },
};

export default function ViewerPage() {
  return (
    <div className="workspace">
      <Header />
      <Viewer />
    </div>
  );
}
