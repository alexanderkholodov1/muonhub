import { useRef } from "react";
import { v2 as dp } from "@muonhub/data-provider";

/**
 * One id per form, not per click. After an answer that never came, sending the form again repeats the
 * same id, so it cannot create a second record; "already exists" then means the first try was saved.
 */
export function useCreateOnce(makeId: () => string): {
  id: () => string;
  create: (run: () => Promise<unknown>) => Promise<void>;
} {
  const current = useRef<string | null>(null);
  return {
    id: () => (current.current ??= makeId()),
    create: async (run) => {
      try {
        await run();
      } catch (error) {
        if (!(error instanceof dp.DataProviderError && error.code === "already-exists"))
          throw error;
      }
      current.current = null;
    },
  };
}
