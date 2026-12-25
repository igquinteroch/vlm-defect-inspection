import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { DataModeProvider } from "@/lib/data-mode";
import { PREFERENCES_SCRIPT, PreferencesProvider } from "@/lib/preferences";

import "./globals.css";

/** The title is in AppShell, because it changes with the language. */
export const metadata: Metadata = {
  description:
    "AI inspects a circuit board photo and tells you what's wrong and where. Try it with sample boards. Portfolio demo with public data and a fictional client.",
};

export const viewport: Viewport = { themeColor: "#0e3b2c" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script below changes attributes of <html> before React starts.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFERENCES_SCRIPT }} />
      </head>
      <body>
        <PreferencesProvider>
          <DataModeProvider>
            <AppShell>{children}</AppShell>
          </DataModeProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
