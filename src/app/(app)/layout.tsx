import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { Nav } from "@/components/app/nav";
import { ROLE_LABELS } from "@/domain/labels";
import { requireActor } from "@/server/auth/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  return (
    <div className="md:grid md:min-h-dvh md:grid-cols-[13rem_1fr]">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">Skip to content</a>
      <aside className="hidden border-r bg-card md:block">
        <div className="sticky top-0 flex h-dvh flex-col p-3">
          <Link href="/today" className="mb-4 px-2.5 pt-1 leading-tight">
            <span className="block text-base font-semibold">Nasaq</span>
            <span className="text-muted-foreground">Sales Intelligence</span>
          </Link>
          <Nav placement="side" />
          <div className="mt-auto border-t px-2.5 pt-3">
            <p className="truncate font-medium" title={actor.email}><bdi>{actor.name ?? actor.email}</bdi></p>
            <p className="text-muted-foreground">{ROLE_LABELS[actor.role]}</p>
            <form action={signOut}><button className="mt-1 text-muted-foreground hover:text-foreground hover:underline">Sign out</button></form>
          </div>
        </div>
      </aside>
      <main id="content" className="min-w-0 px-4 pt-4 pb-24 md:px-6 md:pt-5 md:pb-10">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"><Nav placement="bottom" /></div>
    </div>
  );
}
