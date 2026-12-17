import { Empty } from "@/components/app/page";
import { getT } from "@/app/locale";

export default async function NotFound() {
  const t = await getT();
  return <Empty title={t("Nothing here")} action={{ href: "/today", label: t("Go to Today") }}>{t("This page does not exist, or the item was removed.")}</Empty>;
}
