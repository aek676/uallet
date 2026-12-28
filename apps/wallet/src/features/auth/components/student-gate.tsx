import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo } from "react";

import { LoadErrorScreen } from "#/components/load-error-screen";
import { LoadingScreen } from "#/components/loading-screen";
import type { Student } from "#/features/auth/api/get-student-session";
import { logOut } from "#/features/auth/api/log-out";
import { PasskeyLoginScreen } from "#/features/auth/components/passkey-login-screen";
import { useStudentSession } from "#/features/auth/hooks/use-student-session";
import { ConnectedAccountProvider } from "#/hooks/use-connected-account";
import { STUDENT_SESSION_KEY } from "#/lib/query-client";

/**
 * The login gate of the passkey wallet: `children` for a student with a
 * session, and the login in their place without one.
 */
export function StudentGate({ children }: { children: ReactNode }) {
  const { data, error } = useStudentSession();

  // What's known wins over a failed check: it mustn't throw the student out.
  if (data === undefined) {
    return error ? <LoadErrorScreen /> : <LoadingScreen />;
  }
  if (data === null) return <PasskeyLoginScreen />;
  return <StudentAccount student={data}>{children}</StudentAccount>;
}

function StudentAccount({
  student: { address, email },
  children,
}: {
  student: Student;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const user = useMemo(() => ({ email }), [email]);
  const logout = useCallback(async () => {
    await logOut();
    // A check still on its way would bring the student back.
    await queryClient.cancelQueries({ queryKey: STUDENT_SESSION_KEY });
    queryClient.setQueryData(STUDENT_SESSION_KEY, null);
  }, [queryClient]);

  return (
    <ConnectedAccountProvider
      address={address}
      user={user}
      logout={logout}
      // Paying with the passkey isn't built yet (#107).
      payer={null}
    >
      {children}
    </ConnectedAccountProvider>
  );
}
