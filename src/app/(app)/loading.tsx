import { getT } from "@/app/locale";
import { Skeleton } from "@/components/ui/skeleton";

export default async function Loading() {
  const t = await getT();
  return (
    <div role="status" aria-label={t("Loading")}>
      <Skeleton className="mb-6 h-7 w-48" />
      <div className="grid gap-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
    </div>
  );
}
