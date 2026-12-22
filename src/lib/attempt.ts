import { t } from "@/i18n";
import { toast } from "@/kit";
import { FileError } from "./files";
import { EngineError } from "./protocol";
import { sayTrouble } from "./words";

/** What went wrong, in the language of the page. */
export function messageOf(error: unknown): string {
  if (error instanceof EngineError) return sayTrouble(error.trouble);
  if (error instanceof FileError) return t(error.message);
  return t("Something went wrong.");
}

/** Do something that may not work, and say so when it does not. */
export async function attempt(work: () => unknown): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    toast.error(messageOf(error), { id: "trouble" });
    return false;
  }
}
