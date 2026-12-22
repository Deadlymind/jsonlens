"use client";
import { toast } from "@/kit";
import { clearSavedWork } from "@/lib/storage";

export function ClearSavedWork() {
  return (
    <button
      type="button"
      className="btn"
      onClick={() => {
        clearSavedWork().then(
          () => toast.success("Saved work deleted. Nothing of your documents is kept in this browser."),
          () => toast.error("This browser did not allow deleting the saved work. You can clear the data of this site in the browser settings."),
        );
      }}
    >
      Clear saved work
    </button>
  );
}
