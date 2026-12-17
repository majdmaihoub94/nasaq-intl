import Link from "next/link";
import { getT } from "./locale";

export default async function NotFound() {
  const t = await getT();
  return (
    <main className="mx-auto max-w-sm px-4 py-20">
      <h1 className="text-xl font-semibold">{t("Page not found")}</h1>
      <p className="mt-1 text-muted-foreground"><Link href="/today" className="underline">{t("Go to Today")}</Link></p>
    </main>
  );
}
