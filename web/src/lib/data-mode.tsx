"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { demoSource } from "./api/demo";
import { API_URL, checkHealth, liveSource } from "./api/live";
import type { DataSource, Health } from "./api/types";

type Backend = "checking" | "online" | "offline";

type DataMode = {
  /** Always starts in demo. Live needs a backend that answers and the visitor's choice. */
  mode: "demo" | "live";
  source: DataSource;
  backend: Backend;
  health: Health | null;
  /** Why live inspection is not available, in a sentence. */
  offlineReason: string;
  setMode: (mode: "demo" | "live") => void;
  checkAgain: () => void;
};

const Context = createContext<DataMode | null>(null);

const FIRST_CHECK_MS = 5_000;
const COLD_START_MS = 45_000; // a backend that scaled to zero loads its models before answering

export function DataModeProvider({ children }: { children: ReactNode }) {
  const [wanted, setMode] = useState<"demo" | "live">("demo");
  const [backend, setBackend] = useState<Backend>("checking");
  const [health, setHealth] = useState<Health | null>(null);

  const check = useCallback(async (timeout: number) => {
    const answer = await checkHealth(timeout);
    setHealth(answer);
    setBackend(answer ? "online" : "offline");
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => check(FIRST_CHECK_MS));
  }, [check]);

  const value = useMemo<DataMode>(() => {
    const mode = wanted === "live" && backend === "online" ? "live" : "demo";
    return {
      mode,
      source: mode === "live" ? liveSource : demoSource,
      backend,
      health,
      offlineReason: API_URL
        ? "The inspection backend is not responding. It may be starting up or turned off."
        : "This site has no inspection backend connected.",
      setMode,
      checkAgain: () => {
        setBackend("checking");
        void check(COLD_START_MS);
      },
    };
  }, [wanted, backend, health, check]);

  return <Context value={value}>{children}</Context>;
}

export function useDataMode(): DataMode {
  const value = useContext(Context);
  if (!value) throw new Error("useDataMode needs a DataModeProvider");
  return value;
}
