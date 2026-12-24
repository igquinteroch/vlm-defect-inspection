import type { Metadata } from "next";

import { ReviewQueueScreen } from "./screen";

export const metadata: Metadata = { title: "Review queue" };

export default function Page() {
  return <ReviewQueueScreen />;
}
