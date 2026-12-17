"use client";

import { useT } from "@/components/app/i18n";
import Link from "next/link";
import { useState } from "react";
import { erasePeopleAction } from "@/app/actions/sales";
import { ActionButton } from "@/components/app/action-button";
import { Panel } from "@/components/app/page";

export function EraseForm({ people }: { people: { id: string; name: string; company: string; companyId: string; lines: string[] }[] }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [keep, setKeep] = useState(true);
  const t = useT();
  return (
    <div className="grid gap-3">
      <Panel><ul className="divide-y">{people.map((p) => (
        <li key={p.id} className="flex gap-3 px-4 py-2.5">
          <input type="checkbox" aria-label={t("Choose {name}", { name: p.name })} checked={chosen.includes(p.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.id] : c.filter((x) => x !== p.id)))} className="mt-1 size-4 shrink-0 accent-primary" />
          <div className="min-w-0">
            <p className="font-medium"><bdi>{p.name}</bdi> {t("at")} <Link href={`/companies/${p.companyId}`} className="hover:underline"><bdi>{p.company}</bdi></Link></p>
            {p.lines.map((l) => <p key={l} className="break-words text-muted-foreground" dir="auto">{l}</p>)}
          </div>
        </li>
      ))}</ul></Panel>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
        <span>{t("Keep their email and phone on the do-not-contact list")}<span className="block text-muted-foreground">{t("So that a later search cannot add them again. Only the address or number is kept.")}</span></span>
      </label>
      <ActionButton variant="destructive" className="justify-self-start" disabled={!chosen.length} action={() => erasePeopleAction(chosen, keep)} success={t("Personal data deleted")}
        confirm={{ title: chosen.length === 1 ? t("Delete this person?") : t("Delete {people}?", { people: t.count(chosen.length, "person", "people") }), body: t("Their contact records, drafts and outreach notes are deleted. Outreach counts stay, without the person. This cannot be undone."), button: t("Delete") }}>
        {t("Delete chosen")}
      </ActionButton>
    </div>
  );
}
