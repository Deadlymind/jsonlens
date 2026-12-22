import type { Metadata } from "next";
import { Hero } from "@/components/home/hero";
import { Islands } from "@/components/home/islands";
import { Notations } from "@/components/home/notations";
import { Question } from "@/components/home/question";
import { Tools } from "@/components/home/tools";
import { site } from "@/lib/site";
import "@/styles/map.css";
import "@/styles/lens.css";
import "@/styles/home.css";

export const metadata: Metadata = {
  title: { absolute: site.title },
  description: site.description,
  alternates: { canonical: "/" },
};

export default function HomePage() {
  return (
    <main id="content" className="home">
      <Hero />
      <Notations />
      <Question />
      <Islands />
      <Tools />
    </main>
  );
}
