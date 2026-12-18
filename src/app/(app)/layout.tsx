import { KeyRound, LogOut } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { getT } from "@/app/locale";
import { LanguageSwitch } from "@/components/app/language-switch";
import { Nav } from "@/components/app/nav";
import { ROLE_LABELS } from "@/domain/labels";
import { requireActor } from "@/server/auth/session";

const initials = (text: string) => text.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const who = actor.name ?? actor.email;
  const t = await getT();
  return (
    <div className="min-h-dvh">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">{t("Skip to content")}</a>
      <header className="sticky top-0 z-40 px-3 pt-3 md:px-5">
        <div className="surface mx-auto flex h-16 max-w-7xl items-center gap-3 rounded-2xl px-3 md:gap-5 md:px-4">
          <Link href="/today" className="flex shrink-0 items-center gap-2" aria-label={t("Nasaq Sales Intelligence, Today")}>
            <Image src="/brand/logo.png" alt="" width={560} height={236} priority unoptimized className="hidden h-9 w-auto lg:block" />
            <Image src="/brand/mark.png" alt="" width={192} height={205} priority unoptimized className="h-9 w-auto lg:hidden" />
            <span className="hidden max-w-20 border-s ps-3 text-xs leading-tight font-medium text-muted-foreground xl:block">{t("Sales Intelligence")}</span>
          </Link>
          <div className="hidden min-w-0 flex-1 justify-center md:flex"><Nav placement="top" /></div>
          <div className="ms-auto flex shrink-0 items-center gap-2.5 md:ms-0">
            <div className="hidden text-end leading-tight sm:block">
              <p className="max-w-40 truncate font-medium" title={actor.email}><bdi>{who}</bdi></p>
              <p className="text-xs text-muted-foreground">{t(ROLE_LABELS[actor.role])}</p>
            </div>
            <span aria-hidden className="grid size-9 place-items-center rounded-full bg-linear-to-br from-brand-teal to-brand-navy text-xs font-semibold text-white ring-2 ring-white">{initials(who)}</span>
            <LanguageSwitch />
            <Link href="/set-password" aria-label={t("Change password")} title={t("Change password")} className="grid size-9 place-items-center rounded-full border border-white bg-white/70 text-muted-foreground shadow-xs transition hover:bg-white hover:text-foreground">
              <KeyRound className="size-4" aria-hidden />
            </Link>
            <form action={signOut}>
              <button aria-label={t("Sign out")} title={t("Sign out")} className="grid size-9 place-items-center rounded-full border border-white bg-white/70 text-muted-foreground shadow-xs transition hover:bg-white hover:text-foreground">
                <LogOut className="size-4 rtl:rotate-180" aria-hidden />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main id="content" className="min-w-0 px-3 pt-5 pb-28 md:px-5 md:pt-6 md:pb-12">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
      <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 md:hidden">
        <div className="surface rounded-2xl p-1"><Nav placement="bottom" /></div>
      </div>
    </div>
  );
}
