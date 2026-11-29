import { WordStatus } from "@prisma/client";

export type TWordAction = "KNOW" | "DONT_KNOW" | "DELETE";

export type TWordTransition = {
  status: WordStatus;
  // true: the word goes to the end of the round (position = max + 1)
  moveToEnd: boolean;
};

// The three-button rules. DELETED is terminal (null = no transition allowed).
export const nextWordState = (
  current: WordStatus,
  action: TWordAction
): TWordTransition | null => {
  if (current === WordStatus.DELETED) return null;
  switch (action) {
    case "KNOW":
      return { status: WordStatus.KNOWN, moveToEnd: false };
    case "DONT_KNOW":
      return { status: WordStatus.TO_LEARN, moveToEnd: true };
    case "DELETE":
      return { status: WordStatus.DELETED, moveToEnd: false };
  }
};

export type TSyncDecision =
  | { apply: false }
  | { apply: true; status: WordStatus; moveToEnd: boolean };

// Offline sync, last write wins: a DELETED row is never changed and a row
// modified after the client's change is kept.
export const decideSyncChange = (
  row: { status: WordStatus; updatedAt: Date },
  change: { status: WordStatus; clientUpdatedAt: Date }
): TSyncDecision => {
  if (row.status === WordStatus.DELETED) return { apply: false };
  if (row.updatedAt.getTime() > change.clientUpdatedAt.getTime())
    return { apply: false };
  if (row.status === change.status) return { apply: false };
  return {
    apply: true,
    status: change.status,
    moveToEnd: change.status === WordStatus.TO_LEARN,
  };
};
