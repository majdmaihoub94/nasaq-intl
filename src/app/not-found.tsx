import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-sm px-4 py-20">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-1 text-muted-foreground"><Link href="/today" className="underline">Go to Today</Link></p>
    </main>
  );
}
