import type { Metadata } from "next";
import { Footer } from "@/components/site/footer";
import { Header } from "@/components/site/header";

export const metadata: Metadata = {
  title: "Viewer",
  description: "Open a JSON document and work on it as text, tree, table and map.",
  alternates: { canonical: "/viewer/" },
};

export default function ViewerPage() {
  return (
    <>
      <Header />
      <main id="content">
        <h1>Viewer</h1>
      </main>
      <Footer />
    </>
  );
}
