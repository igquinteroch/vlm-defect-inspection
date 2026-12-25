import type { Metadata } from "next";

import { BatchScreen } from "./screen";

export const metadata: Metadata = { title: "Upload a batch" };

export default function Page() {
  return <BatchScreen />;
}
