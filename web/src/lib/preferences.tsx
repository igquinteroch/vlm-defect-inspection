"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from "react";

/**
 * Language and theme, kept in this browser. The pages are built once, in English and with both
 * themes, so PREFERENCES_SCRIPT applies what the visitor chose before anything is painted.
 */

export type Lang = "en" | "es";
type Theme = "light" | "dark";
/** Picks the text of the current language. Both are always written together, so none is missing. */
export type T = <V>(en: V, es: V) => V;

const LANG_KEY = "vlm-inspection-lang";
const THEME_KEY = "vlm-inspection-theme";
const CHANGED = "vlm-inspection-preferences";
const DARK = "(prefers-color-scheme: dark)";

/** English is what the server sends, so a Spanish page stays hidden until React has translated it. */
export const PREFERENCES_SCRIPT = `(function(d){try{
var t=localStorage.getItem("${THEME_KEY}");if(t==="dark"||t==="light")d.dataset.theme=t;
if(localStorage.getItem("${LANG_KEY}")==="es"){d.lang="es";d.dataset.translating="";
setTimeout(function(){delete d.dataset.translating},3000)}
}catch(e){}})(document.documentElement)`;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked: the choice lasts until the page is left
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Nothing to do: see `read`.
  }
}

let blocked: { lang?: Lang; theme?: Theme | null } = {}; // the choice when storage is blocked

const readLang = (): Lang => ((read(LANG_KEY) ?? blocked.lang) === "es" ? "es" : "en");
const systemTheme = (): Theme => (matchMedia(DARK).matches ? "dark" : "light");
function readTheme(): Theme {
  const chosen = read(THEME_KEY) ?? blocked.theme;
  return chosen === "dark" || chosen === "light" ? chosen : systemTheme();
}

function subscribe(onChange: () => void) {
  const system = matchMedia(DARK);
  system.addEventListener("change", onChange);
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange); // another tab
  return () => {
    system.removeEventListener("change", onChange);
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

type Preferences = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: T;
  theme: Theme;
  toggleTheme: () => void;
};
const Context = createContext<Preferences | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore<Lang>(subscribe, readLang, () => "en");
  const theme = useSyncExternalStore<Theme>(subscribe, readTheme, () => "light");

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    if (lang === readLang()) delete root.dataset.translating;
  }, [lang]);

  useLayoutEffect(() => {
    const chosen = read(THEME_KEY) ?? blocked.theme;
    if (chosen) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  }, [theme]);

  const setLang = useCallback((next: Lang) => {
    blocked = { ...blocked, lang: next };
    write(LANG_KEY, next);
    window.dispatchEvent(new Event(CHANGED));
  }, []);

  /** Choosing what the system already uses goes back to following it. */
  const toggleTheme = useCallback(() => {
    const next: Theme = readTheme() === "dark" ? "light" : "dark";
    const chosen = next === systemTheme() ? null : next;
    blocked = { ...blocked, theme: chosen };
    write(THEME_KEY, chosen);
    window.dispatchEvent(new Event(CHANGED));
  }, []);

  const value = useMemo<Preferences>(
    () => ({
      lang,
      setLang,
      t: (en, es) => (lang === "es" ? es : en),
      theme,
      toggleTheme,
    }),
    [lang, setLang, theme, toggleTheme],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function usePreferences(): Preferences {
  const value = useContext(Context);
  if (!value) throw new Error("usePreferences needs PreferencesProvider");
  return value;
}
