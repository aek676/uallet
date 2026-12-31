import { useQuery } from "@tanstack/react-query";

import { isApiError } from "@repo/api-client/errors";

import {
  getStudentSession,
  type Student,
} from "#/features/auth/api/get-student-session";
import { STUDENT_SESSION_KEY } from "#/lib/query-client";

/**
 * The student's session: `null` when logged out. An app left open for days asks
 * again when the student comes back to it, which keeps the session going and
 * notices one that ended.
 */
export function useStudentSession() {
  return useQuery({
    queryKey: STUDENT_SESSION_KEY,
    queryFn: async ({ signal }): Promise<Student | null> => {
      try {
        return await getStudentSession({ signal });
      } catch (error) {
        if (isApiError(error) && error.status === 401) return null;
        throw error;
      }
    },
    // Offline is an error, not a wait with nothing on screen.
    networkMode: "always",
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: true,
  });
}
