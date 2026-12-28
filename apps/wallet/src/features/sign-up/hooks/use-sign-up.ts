import { useCallback, useRef, useState } from "react";

import {
  createSignUpDraftStore,
  restoreSignUp,
  toSignUpDraft,
} from "#/features/sign-up/utils/sign-up-draft";
import {
  type SignUpEvent,
  signUpReducer,
} from "#/features/sign-up/utils/sign-up-state";

export type Dispatch = (event: SignUpEvent) => void;

/**
 * The sign-up's state, saved to the draft as it changes: in `dispatch`, so a
 * passkey created after the screen is gone is kept too.
 */
export function useSignUp() {
  const [store] = useState(createSignUpDraftStore);
  const [state, setState] = useState(() =>
    restoreSignUp(store.getSnapshot()[0]),
  );
  const latest = useRef(state);

  const dispatch = useCallback<Dispatch>(
    (event) => {
      const next = signUpReducer(latest.current, event);
      latest.current = next;
      const draft = toSignUpDraft(next);
      if (draft) store.add(draft);
      else store.clear();
      setState(next);
    },
    [store],
  );

  return { state, dispatch };
}
