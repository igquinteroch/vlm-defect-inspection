"use client";

import { useCallback, useEffect, useState } from "react";

type State<T> = { load: unknown; attempt: number; data?: T; error?: string };

/** Runs `load` (memoize it with useCallback). Keeps the previous data while new data arrives. */
export function useQuery<T>(load: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State<T>>({ load: null, attempt: 0 });

  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setState({ load, attempt, data }),
      (error: Error) => current && setState({ load, attempt, error: error.message }),
    );
    return () => {
      current = false;
    };
  }, [load, attempt]);

  return {
    data: state.data,
    error: state.error,
    loading: state.load !== load || state.attempt !== attempt,
    reload: useCallback(() => setAttempt((n) => n + 1), []),
  };
}
