import type { Metadata } from "next";
import { Workspace } from "@/components/lens/workspace";

export const metadata: Metadata = {
  title: "Viewer — format, validate, query, diff and convert JSON",
  description:
    "Paste or open a JSON document and explore it in your browser: format, validate, repair, browse the tree, search, run JSONPath queries, compare two documents and convert to YAML, CSV or TypeScript.",
  alternates: { canonical: "/viewer/" },
};

export default function ViewerPage() {
  return <Workspace />;
}
