import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { DataModeProvider } from "@/lib/data-mode";

export const metadata: Metadata = {
  title: { default: "VLM Defect Inspection", template: "%s · VLM Defect Inspection" },
  description:
    "Visual quality inspection for circuit boards: a vision-language model reports the defect and an operator decides. Demo with public data and a fictional client.",
};

export const viewport: Viewport = { themeColor: "#0e3b2c" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DataModeProvider>
          <AppShell>{children}</AppShell>
        </DataModeProvider>
      </body>
    </html>
  );
}
