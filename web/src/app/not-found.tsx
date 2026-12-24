import Link from "next/link";

import { buttonClass, PageHeader } from "@/components/ui";

export default function NotFound() {
  return (
    <>
      <PageHeader title="This page does not exist">
        The address may be wrong or out of date.
      </PageHeader>
      <Link href="/" className={buttonClass("primary")}>
        Go to the overview
      </Link>
    </>
  );
}
