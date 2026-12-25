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
import {
  API_URL,
  ApiError,
  checkHealth,
  fetchAccess,
  liveSource,
  setAdminToken,
  warmUp,
} from "./api/live";
import type { Access, DataSource, Health } from "./api/types";

/** `starting`: no answer yet, and a backend that was asleep needs a while. Not a failure. */
type Backend = "checking" | "starting" | "online" | "offline";

type DataMode = {
  /**
   * What Operations and Settings read. Visitors always see the stored demo data; the live database
   * is for whoever has the administration token, or for a backend that does not ask for one.
   */
  mode: "demo" | "live";
  source: DataSource;
  backend: Backend;
  health: Health | null;
  /** What this browser may do. Null until the backend says it. */
  access: Access | null;
  /** Throws if the token is wrong. */
  signIn: (token: string) => Promise<void>;
  signOut: () => void;
  refreshAccess: () => void;
  /** Asks the backend to load its models, once per session. Costs no inspection. */
  prepare: () => void;
  /** The backend was asleep and is still loading its models. */
  preparing: boolean;
  /** Waits for a backend that is starting, and tries again if it was off. */
  whenOnline: () => Promise<boolean>;
  checkAgain: () => void;
};

const Context = createContext<DataMode | null>(null);

const FIRST_CHECK_MS = 5_000;
const RETRY_MS = 3_000;
const COLD_START_MS = 90_000; // a backend that scaled to zero has to start again
const PREPARING_NOTICE_MS = 700; // models already loaded answer sooner: no notice then
const WARM_KEY = "vlm-inspection-warmed-up";
const TOKEN_KEY = "vlm-inspection-admin-token";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Only for this tab: closing it forgets the value. */
const stored = (key: string) => ({
  read() {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null; // storage blocked
    }
  },
  write(value: string | null) {
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch {
      // It still works until the page is reloaded.
    }
  },
});
const storedToken = stored(TOKEN_KEY);
const storedWarmUp = stored(WARM_KEY);

export function DataModeProvider({ children }: { children: ReactNode }) {
  const [backend, setBackend] = useState<Backend>("checking");
  const [health, setHealth] = useState<Health | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [preparing, setPreparing] = useState(false);
  const checks = useRef(0);
  const warming = useRef(false);
  const settled = useRef<boolean | null>(null); // null while a check is running
  const waiting = useRef<((online: boolean) => void)[]>([]);

  const settle = useCallback((online: boolean) => {
    settled.current = online;
    for (const resolve of waiting.current.splice(0)) resolve(online);
  }, []);

  const cancelChecks = useCallback(() => {
    checks.current++;
  }, []);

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
      // Any other error shows up where the backend is needed.
    }
  }, []);

  const check = useCallback(async () => {
    const id = ++checks.current; // a newer check replaces this one
    settled.current = null;
    const deadline = Date.now() + COLD_START_MS;
    let timeout = FIRST_CHECK_MS;
    for (;;) {
      const answer = await checkHealth(timeout);
      if (checks.current !== id) return;
      if (answer) {
        setHealth(answer);
        setBackend("online");
        settle(true);
        setAdminToken(storedToken.read());
        void refreshAccess();
        return;
      }
      const left = deadline - Date.now();
      if (!API_URL || left <= 0) {
        setBackend("offline");
        settle(false);
        return;
      }
      setBackend("starting");
      await wait(Math.min(RETRY_MS, left));
      if (checks.current !== id) return;
      timeout = Math.max(1_000, deadline - Date.now());
    }
  }, [refreshAccess, settle]);

  useEffect(() => {
    void Promise.resolve().then(check);
    return cancelChecks;
  }, [check, cancelChecks]);

  /** The answer of the check that is running, or of the last one. */
  const online = useCallback(
    () =>
      settled.current === null
        ? new Promise<boolean>((resolve) => waiting.current.push(resolve))
        : Promise.resolve(settled.current),
    [],
  );

  const checkAgain = useCallback(() => {
    setBackend("starting");
    void check();
  }, [check]);

  /** Repeated only if the request was lost, or the page was closed during it. */
  const prepare = useCallback(async () => {
    if (warming.current || storedWarmUp.read()) return;
    warming.current = true;
    if (!(await online())) {
      warming.current = false;
      return;
    }
    const notice = setTimeout(() => setPreparing(true), PREPARING_NOTICE_MS);
    try {
      await warmUp();
      storedWarmUp.write("done");
    } catch {
      warming.current = false; // inspections still work, only slower
    } finally {
      clearTimeout(notice);
      setPreparing(false);
    }
  }, [online]);

  const mode = backend === "online" && access?.admin ? "live" : "demo";
  const value = useMemo<DataMode>(
    () => ({
      mode,
      source: mode === "live" ? liveSource : demoSource,
      backend,
      health,
      access,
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
      prepare: () => void prepare(),
      preparing,
      whenOnline() {
        if (settled.current === false) checkAgain();
        return online();
      },
      checkAgain,
    }),
    [mode, backend, health, access, preparing, refreshAccess, prepare, online, checkAgain],
  );

  return <Context value={value}>{children}</Context>;
}

export function useDataMode(): DataMode {
  const value = useContext(Context);
  if (!value) throw new Error("useDataMode needs a DataModeProvider");
  return value;
}
