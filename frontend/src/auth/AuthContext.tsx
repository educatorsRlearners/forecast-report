import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiGet, configureApi } from "../api/client";
import type { Me } from "../api/client";
import { useRouter } from "../router";
import { clearToken, readToken, writeToken } from "./session";

export type SignInResult = { ok: true; me: Me } | { ok: false; reason: "unrecognised" | "unavailable" };

interface AuthValue {
  token: string | null;
  me: Me | undefined;
  meLoading: boolean;
  meError: ApiError | null;
  signIn: (code: string) => Promise<SignInResult>;
  signOut: () => void;
  /** The path where the server answered 403, so the shell can show the 403 screen. */
  forbiddenAt: string | null;
  retryMe: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { path } = useRouter();
  const [token, setToken] = useState<string | null>(readToken);
  const [forbiddenAt, setForbiddenAt] = useState<string | null>(null);
  const tokenRef = useRef(token);
  const pathRef = useRef(path);
  useLayoutEffect(() => {
    pathRef.current = path;
  }, [path]);

  const clearSession = useCallback(() => {
    tokenRef.current = null;
    clearToken();
    setToken(null);
    setForbiddenAt(null);
    // One user's data must never show for the next.
    queryClient.clear();
  }, [queryClient]);

  useLayoutEffect(() => {
    configureApi({
      getToken: () => tokenRef.current,
      onUnauthorized: clearSession,
      onForbidden: () => setForbiddenAt(pathRef.current),
    });
  }, [clearSession]);

  const meQuery = useQuery({
    queryKey: ["me", token],
    queryFn: ({ signal }) => apiGet("/me", { signal }),
    enabled: token !== null,
    retry: false,
    staleTime: Infinity,
  });

  const signIn = useCallback(
    async (code: string): Promise<SignInResult> => {
      try {
        const me = await apiGet("/me", { token: code });
        tokenRef.current = code;
        writeToken(code);
        queryClient.setQueryData(["me", code], me);
        setToken(code);
        return { ok: true, me };
      } catch (error) {
        const unrecognised = error instanceof ApiError && error.kind === "unauthorized";
        return { ok: false, reason: unrecognised ? "unrecognised" : "unavailable" };
      }
    },
    [queryClient],
  );

  const value = useMemo<AuthValue>(
    () => ({
      token,
      me: token === null ? undefined : meQuery.data,
      meLoading: token !== null && meQuery.isPending,
      meError: token !== null && meQuery.error instanceof ApiError ? meQuery.error : null,
      signIn,
      signOut: clearSession,
      forbiddenAt,
      retryMe: () => void meQuery.refetch(),
    }),
    [token, meQuery, signIn, clearSession, forbiddenAt],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
