import type { Metadata } from "next";

import { ReviewScreen } from "./screen";

export const metadata: Metadata = { title: "Review a board" };

export default async function Page({ params }: PageProps<"/operations/review/[id]">) {
  const { id } = await params;
  return <ReviewScreen key={id} id={id} />;
}
