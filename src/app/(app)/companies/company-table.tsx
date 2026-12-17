"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { assignCompaniesAction } from "@/app/actions/companies";
import { researchCompaniesAction } from "@/app/actions/research";
import { ActionButton } from "@/components/app/action-button";
import { CompanyName, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { count } from "@/lib/format";

export interface CompanyRow {
  id: string; name: string; established: boolean; domain: string | null; segment: string | null; emirates: string;
  stage: string; stageLabel: string; owner: string | null; sources: string; added: string; duplicate: boolean;
  score: { fit: number; intent: number; readiness: number; priority: number; coverage: number } | null;
}

export function CompanyTable({ rows, members, canAssign, canResearch }: { rows: CompanyRow[]; members: { id: string; name: string }[]; canAssign: boolean; canResearch: boolean }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [owner, setOwner] = useState("");
  const [pending, start] = useTransition();
  const body = useRef<HTMLTableSectionElement>(null);
  // Filters may have removed a row that was selected.
  const selected = rows.filter((r) => picked.has(r.id)).map((r) => r.id);

  const toggle = (id: string) => setPicked((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const assign = () => start(async () => {
    const result = await assignCompaniesAction(selected, owner === "none" ? null : owner).catch(() => null);
    if (!result) return void toast.error("The server could not be reached. Try again.");
    if (!result.ok) return void toast.error(result.error);
    toast.success(result.data.changed ? `${count(result.data.changed, "company", "companies")} updated` : "Already assigned that way");
    setPicked(new Set());
    setOwner("");
  });

  const research = async () => {
    const result = await researchCompaniesAction(selected);
    if (result.ok) {
      const { started, skipped, reason } = result.data;
      if (started) toast.success(`Research started for ${count(started, "company", "companies")}`);
      if (skipped) toast.warning(`${count(skipped, "company", "companies")} left out. ${reason ?? ""}`);
      setPicked(new Set());
    }
    return result;
  };

  /** j and k or the arrow keys move between rows, x selects, Enter opens. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    const row = target.closest("tr");
    if (!row || event.metaKey || event.ctrlKey || event.altKey) return;
    const step = event.key === "j" || event.key === "ArrowDown" ? 1 : event.key === "k" || event.key === "ArrowUp" ? -1 : 0;
    if (step) {
      const links = [...(body.current?.querySelectorAll<HTMLElement>("a[data-row]") ?? [])];
      const next = links[links.findIndex((l) => row.contains(l)) + step];
      if (next) {
        event.preventDefault();
        next.focus();
      }
    } else if (event.key === "x" && canAssign && row.dataset.id) toggle(row.dataset.id);
  };

  return (
    <>
      {canAssign && selected.length ? (
        <div className="sticky top-2 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 shadow-sm">
          <p className="mr-2 font-medium" role="status">{selected.length} selected</p>
          <NativeSelect value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Assign to" className="w-48">
            <option value="">Assign to…</option><option value="none">Nobody</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </NativeSelect>
          <Button disabled={!owner || pending} onClick={assign}>{pending ? "Assigning…" : "Assign"}</Button>
          {canResearch ? (
            <ActionButton variant="outline" disabled={selected.length > 50} action={research}
              confirm={{ title: `Research ${count(selected.length, "company", "companies")}?`, body: "Each website is read with Firecrawl and analysed with Claude, which uses both budgets. Companies without a website, and those researched in the last 30 days, are left out.", button: "Start research" }}>
              {selected.length > 50 ? "Research (50 at most)" : "Research"}
            </ActionButton>
          ) : null}
          <Button variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
        </div>
      ) : null}

      <ul className="grid gap-2 md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="flex rounded-lg border bg-card">
            {canAssign ? <label className="flex w-11 shrink-0 items-start justify-center pt-3.5"><input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} className="size-4 accent-primary" /></label> : null}
            <Link href={`/companies/${r.id}`} className={canAssign ? "min-w-0 flex-1 py-2.5 pr-3" : "min-w-0 flex-1 px-3 py-2.5"}>
              <span className="block font-medium break-words"><CompanyName name={r.name} established={r.established} /></span>
              <span className="block truncate text-muted-foreground">{[r.segment, r.emirates].filter(Boolean).join(" · ") || r.domain || "No details yet"}</span>
              <span className="mt-1 flex flex-wrap justify-between gap-x-3"><Status value={r.stage} label={r.stageLabel} />{r.score ? <span className="tabular-nums">Priority {r.score.priority}</span> : null}<span className="text-muted-foreground">{r.owner ?? "Unassigned"}</span></span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="hidden md:block">
        <TableWrap label="Companies">
          <Table>
            <thead><tr>
              {canAssign ? <Th className="w-9 pr-0"><input type="checkbox" aria-label="Select all on this page" className="block size-4 accent-primary" checked={selected.length === rows.length}
                ref={(el) => { if (el) el.indeterminate = selected.length > 0 && selected.length < rows.length; }}
                onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></Th> : null}
              <Th>Company</Th><Th className="text-right">Priority</Th><Th className="text-right">Fit</Th><Th className="text-right">Intent</Th><Th className="text-right">Contact</Th><Th>Segment</Th><Th>Emirate</Th><Th>Status</Th><Th>Salesperson</Th><Th>Added</Th>
            </tr></thead>
            <tbody ref={body} onKeyDown={onKeyDown}>
              {rows.map((r) => (
                <tr key={r.id} data-id={r.id} className="hover:bg-accent/60 has-[input:checked]:bg-accent">
                  {canAssign ? <Td className="pr-0"><input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} className="mt-0.5 block size-4 accent-primary" /></Td> : null}
                  <Td className="max-w-80">
                    <Link data-row href={`/companies/${r.id}`} className="font-medium hover:underline"><CompanyName name={r.name} established={r.established} /></Link>
                    {r.domain && r.domain !== r.name ? <span className="block truncate text-muted-foreground">{r.domain}</span> : null}
                    {r.duplicate ? <span className="block text-warning">Possible duplicate</span> : null}
                  </Td>
                  {r.score ? (
                    <>
                      <Td className="text-right tabular-nums"><span className="font-medium">{r.score.priority}</span><span className="block whitespace-nowrap text-muted-foreground">{r.score.coverage}% known</span></Td>
                      <Td className="text-right tabular-nums">{r.score.fit}</Td><Td className="text-right tabular-nums">{r.score.intent}</Td><Td className="text-right tabular-nums">{r.score.readiness}</Td>
                    </>
                  ) : <Td colSpan={4} className="text-right whitespace-nowrap text-muted-foreground">Not scored</Td>}
                  <Td className="max-w-52">{r.segment ?? <span className="text-muted-foreground">None</span>}</Td>
                  <Td>{r.emirates || <span className="text-muted-foreground">Unknown</span>}</Td>
                  <Td><Status value={r.stage} label={r.stageLabel} /></Td>
                  <Td><bdi>{r.owner ?? <span className="text-muted-foreground">Unassigned</span>}</bdi></Td>
                  <Td className="text-muted-foreground"><span className="whitespace-nowrap">{r.added}</span><span className="block">{r.sources}</span></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      </div>
    </>
  );
}
