"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { reviewResultsAction } from "@/app/actions/discovery";
import { CompanyName, External, Panel, Status } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { DECISION_LABELS } from "@/domain/labels";
import { count } from "@/lib/format";

interface Row {
  id: string; title: string | null; url: string | null; domain: string | null; snippet: string | null; reasons: string[]; decision: keyof typeof DECISION_LABELS; score: number | null;
  companyId: string | null; companyName: string | null; companyEstablished: boolean; isNew: boolean | null;
}

export function ResultTable({ runId, rows, reviewable }: { runId: string; rows: Row[]; reviewable: boolean }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const open = reviewable ? rows.filter((r) => r.decision === "needs_review") : [];
  const selected = open.filter((r) => picked.has(r.id)).map((r) => r.id);

  const review = (ids: string[], decision: "accept" | "reject") => start(async () => {
    const result = await reviewResultsAction(runId, ids, decision).catch(() => null);
    if (!result) return void toast.error("The server could not be reached. Try again.");
    if (!result.ok) return void toast.error(result.error);
    toast.success(`${count(result.data.changed, "result")} ${decision === "accept" ? "accepted" : "rejected"}`);
    setPicked(new Set());
  });

  return (
    <>
      {open.length > 1 ? (
        <div className="surface sticky top-[5.5rem] z-20 mb-2 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2">
          <label className="me-2 flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={selected.length === open.length} onChange={(e) => setPicked(e.target.checked ? new Set(open.map((r) => r.id)) : new Set())} />
            {selected.length ? `${selected.length} selected` : `Select all ${open.length} to review`}</label>
          {selected.length ? <><Button size="sm" disabled={pending} onClick={() => review(selected, "accept")}>Accept</Button><Button size="sm" variant="outline" disabled={pending} onClick={() => review(selected, "reject")}>Reject</Button></> : null}
        </div>
      ) : null}
      <Panel><ul className="divide-y">{rows.map((r) => (
        <li key={r.id} className="flex gap-3 px-3 py-3 max-md:flex-wrap">
          {open.length > 1 ? <span className="w-4 shrink-0 pt-0.5">{r.decision === "needs_review" ? <input type="checkbox" className="size-4 accent-primary" aria-label={`Select ${r.title ?? r.domain ?? "result"}`} checked={picked.has(r.id)}
            onChange={() => setPicked((old) => { const next = new Set(old); if (!next.delete(r.id)) next.add(r.id); return next; })} /> : null}</span> : null}
          <div className="min-w-0 flex-1 max-md:basis-4/5">
            <p className="font-medium break-words"><bdi>{r.title ?? r.domain ?? "Untitled"}</bdi></p>
            {r.url ? <p className="truncate"><External href={r.url}>{r.url.replace(/^https?:\/\//, "")}</External></p> : null}
            {r.snippet ? <p className="mt-1 line-clamp-2 max-w-prose text-muted-foreground" dir="auto">{r.snippet}</p> : null}
            {r.reasons.length ? <p className="mt-1 text-muted-foreground">{r.reasons.join(". ")}</p> : null}
            {r.companyId ? <p className="mt-1">{r.isNew ? "Added" : "Already known as"} <Link href={`/companies/${r.companyId}`} className="text-primary underline underline-offset-2"><CompanyName name={r.companyName ?? ""} established={r.companyEstablished} /></Link></p> : null}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2 max-md:w-full max-md:flex-row max-md:items-center max-md:justify-between">
            <Status value={r.decision} label={DECISION_LABELS[r.decision]} />
            {r.score !== null && r.decision !== "rejected" ? <span className="text-muted-foreground tabular-nums">Relevance {r.score}</span> : null}
            {reviewable && r.decision === "needs_review" ? <div className="flex gap-1.5"><Button size="sm" disabled={pending} onClick={() => review([r.id], "accept")}>Accept</Button><Button size="sm" variant="outline" disabled={pending} onClick={() => review([r.id], "reject")}>Reject</Button></div> : null}
            {reviewable && r.decision === "rejected" && r.domain ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => review([r.id], "accept")}>Accept anyway</Button> : null}
          </div>
        </li>
      ))}</ul></Panel>
    </>
  );
}
