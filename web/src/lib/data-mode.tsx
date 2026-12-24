"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { demoSource } from "./api/demo";
import { API_URL, ApiError, checkHealth, fetchAccess, liveSource, setAdminToken } from "./api/live";
import type { Access, DataSource, Health } from "./api/types";

/** `starting`: no answer yet, and a backend that was asleep needs a while. Not a failure. */
type Backend = "checking" | "starting" | "online" | "offline";

type DataMode = {
  /** Always starts in demo. Live needs a backend that answers and the visitor's choice. */
  mode: "demo" | "live";
  source: DataSource;
  backend: Backend;
  health: Health | null;
  /** What this browser may do in live. Null in demo mode and until the backend says it. */
  access: Access | null;
  /** Throws if the token is wrong. */
  signIn: (token: string) => Promise<void>;
  signOut: () => void;
  refreshAccess: () => void;
  /** Why live inspection is not available, in a sentence. */
  offlineReason: string;
  setMode: (mode: "demo" | "live") => void;
  checkAgain: () => void;
};

const Context = createContext<DataMode | null>(null);

const FIRST_CHECK_MS = 5_000;
const RETRY_MS = 3_000;
const COLD_START_MS = 90_000; // a backend that scaled to zero has to start again
const TOKEN_KEY = "vlm-inspection-admin-token";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Only for this tab: closing it forgets the token. */
const storedToken = {
  read() {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null; // storage blocked
    }
  },
  write(token: string | null) {
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // It still works until the page is reloaded.
    }
  },
};

export function DataModeProvider({ children }: { children: ReactNode }) {
  const [wanted, setWanted] = useState<"demo" | "live">("demo");
  const [backend, setBackend] = useState<Backend>("checking");
  const [health, setHealth] = useState<Health | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const checks = useRef(0);

  const cancelChecks = useCallback(() => {
    checks.current++;
  }, []);

  const check = useCallback(async () => {
    const id = ++checks.current; // a newer check replaces this one
    const deadline = Date.now() + COLD_START_MS;
    let timeout = FIRST_CHECK_MS;
    for (;;) {
      const answer = await checkHealth(timeout);
      if (checks.current !== id) return;
      if (answer) {
        setHealth(answer);
        setBackend("online");
        return;
      }
      const left = deadline - Date.now();
      if (!API_URL || left <= 0) {
        setBackend("offline");
        return;
      }
      setBackend("starting");
      await wait(Math.min(RETRY_MS, left));
      if (checks.current !== id) return;
      timeout = Math.max(1_000, deadline - Date.now());
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(check);
    return cancelChecks;
  }, [check, cancelChecks]);

  const refreshAccess = useCallback(async () => {
    try {
      setAccess(await fetchAccess());
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && storedToken.read()) {
        // The stored token is no longer valid: go on as a visitor.
        storedToken.write(null);
        setAdminToken(null);
        setAccess(await fetchAccess().catch(() => null));
      }
      // Any other error shows up in the screen that needs the backend.
    }
  }, []);

  const value = useMemo<DataMode>(() => {
    const mode = wanted === "live" && backend === "online" ? "live" : "demo";
    return {
      mode,
      // A new object when the permissions change, so the screens load again.
      source: mode === "live" ? { ...liveSource } : demoSource,
      backend,
      health,
      access: mode === "live" ? access : null,
      async signIn(token) {
        setAdminToken(token);
        try {
          setAccess(await fetchAccess());
          storedToken.write(token);
        } catch (error) {
          setAdminToken(storedToken.read());
          throw error;
        }
      },
      signOut() {
        storedToken.write(null);
        setAdminToken(null);
        setAccess(null);
        void refreshAccess();
      },
      refreshAccess: () => void refreshAccess(),
      offlineReason: API_URL
        ? "The inspection backend is not responding right now."
        : "This site has no inspection backend connected.",
      setMode(next) {
        setWanted(next);
        if (next === "live") {
          setAdminToken(storedToken.read());
          void refreshAccess();
        }
      },
      checkAgain() {
        setBackend("starting");
        void check();
      },
    };
  }, [wanted, backend, health, access, check, refreshAccess]);

  return <Context value={value}>{children}</Context>;
}

export function useDataMode(): DataMode {
  const value = useContext(Context);
  if (!value) throw new Error("useDataMode needs a DataModeProvider");
  return value;
}
