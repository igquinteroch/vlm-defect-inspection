"use client";

import Link from "next/link";

import { buttonClass, PageHeader } from "@/components/ui";
import { usePreferences } from "@/lib/preferences";

export default function NotFound() {
  const { t } = usePreferences();
  return (
    <>
      <PageHeader title={t("This page does not exist", "Esta página no existe")}>
        {t(
          "The address may be wrong or out of date.",
          "La dirección puede estar mal o ya no existir.",
        )}
      </PageHeader>
      <Link href="/" className={buttonClass("primary")}>
        {t("Go to the start", "Ir al inicio")}
      </Link>
    </>
  );
}
