import type { Metadata } from "next";

import { InspectScreen } from "./screen";

export const metadata: Metadata = { title: "Inspect" };

export default function Page() {
  return <InspectScreen />;
}
