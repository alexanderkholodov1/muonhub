import { useRef } from "react";
import { v2 as dp } from "@muonhub/data-provider";

/** An earlier try of the form was saved, with values that cannot be changed afterwards. */
export class FirstTrySavedError extends Error {}

/**
 * One id per form, not per click. After an answer that never came, sending the form again repeats the
 * same id, so it cannot create a second record. "Already exists" then means an earlier try was saved,
 * maybe with other values: `amend` leaves what the person sees now, or answers false if it cannot.
 */
export function useCreateOnce(makeId: () => string): {
  id: () => string;
  create: (run: () => Promise<unknown>, amend: () => Promise<boolean>) => Promise<void>;
} {
  const current = useRef<string | null>(null);
  return {
    id: () => (current.current ??= makeId()),
    create: async (run, amend) => {
      try {
        await run();
      } catch (error) {
        if (!(error instanceof dp.DataProviderError && error.code === "already-exists"))
          throw error;
        if (!(await amend())) throw new FirstTrySavedError();
      }
      current.current = null;
    },
  };
}
