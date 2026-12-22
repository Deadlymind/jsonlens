import { appManifest } from "@/kit/manifest";
import { site } from "@/lib/site";

export const dynamic = "force-static";

export default function manifest() {
  return appManifest("jsonlens", { description: site.description, themeColor: "#0f1930", backgroundColor: "#0f1930" });
}
