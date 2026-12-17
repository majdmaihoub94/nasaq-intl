"use client";

import { useState } from "react";
import { saveScoringRulesAction } from "@/app/actions/research";
import { ActionForm, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";
import type { ScoringRules } from "@/domain/scoring";

const GROUPS = [
  { key: "companyFit", title: "Company fit", items: [["serviceCompatibility", "Fits our services"], ["customerSegment", "Fits the segment"], ["partnershipPotential", "Repeat partnership"], ["projectPortfolio", "Relevant projects"], ["geography", "Location"]] },
  { key: "buyingIntent", title: "Buying intent", items: [["activeProject", "Active project"], ["projectStage", "Suitable project stage"], ["procurementEvidence", "Procurement or requirements"], ["recentActivity", "Recent activity"], ["confirmedInterest", "Confirmed interest"]] },
  { key: "priorityWeights", title: "Overall priority", items: [["companyFit", "Company fit"], ["buyingIntent", "Buying intent"], ["contactReadiness", "Contact readiness"]] },
] as const;

export function ScoringForm({ rules, editable }: { rules: ScoringRules; editable: boolean }) {
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(GROUPS.flatMap((g) => g.items.map(([name]) => {
    const value = (rules[g.key] as Record<string, number>)[name]!;
    return [`${g.key}.${name}`, g.key === "priorityWeights" ? Math.round(value * 100) : value];
  }))));
  const totals = GROUPS.map((g) => g.items.reduce((sum, [name]) => sum + (values[`${g.key}.${name}`] || 0), 0));
  return (
    <ActionForm action={saveScoringRulesAction} success="Rules saved. Scores are being recalculated" className="grid gap-4">
      <div className="grid gap-6 md:grid-cols-3">
        {GROUPS.map((g, i) => (
          <fieldset key={g.key} disabled={!editable} className="grid content-start gap-2">
            <legend className="mb-2 font-medium">{g.title}</legend>
            {g.items.map(([name, label]) => {
              const id = `${g.key}.${name}`;
              return (
                <div key={id} className="flex items-center justify-between gap-3">
                  <label htmlFor={id}>{label}</label>
                  <Input id={id} name={id} type="number" min={0} max={100} step={1} required value={Number.isNaN(values[id]) ? "" : values[id]} onChange={(e) => setValues((old) => ({ ...old, [id]: e.target.valueAsNumber }))} className="w-20 text-right" />
                </div>
              );
            })}
            <p className={totals[i] === 100 ? "flex justify-between text-muted-foreground" : "flex justify-between text-destructive"} role="status"><span>{totals[i] === 100 ? "Total" : "Total must be 100"}</span><span className="pr-3 tabular-nums">{totals[i]}</span></p>
          </fieldset>
        ))}
      </div>
      {editable ? <SubmitButton className="justify-self-start" disabled={totals.some((t) => t !== 100)}>Save as a new version</SubmitButton> : <p className="text-muted-foreground">Managers can change these rules.</p>}
    </ActionForm>
  );
}
