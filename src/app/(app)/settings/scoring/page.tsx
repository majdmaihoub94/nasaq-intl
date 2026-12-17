import { PageHeader, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listScoringRules } from "@/server/services/scoring";
import { ScoringForm } from "./scoring-form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Scoring");

export default async function ScoringPage() {
  const actor = await requireActor();
  const t = await getT();
  const versions = await listScoringRules(actor);
  const active = versions.find((v) => v.is_active)!;
  return (
    <>
      <PageHeader title={t("Scoring")} description={t("Scores are calculated from evidence with these rules, never by AI. Saving creates a new version and recalculates every score.")} />
      <div className="grid gap-6">
        <Panel className="max-w-4xl p-4"><ScoringForm key={active.id} rules={active.rules} editable={can(actor, "scoring.manage")} /></Panel>
        <Section title={t("Versions")}>
          <TableWrap label={t("Versions")}><Table>
            <thead><tr><Th>{t("Version")}</Th><Th>{t("Status")}</Th><Th>{t("Priority weights")}</Th><Th>{t("Changed by")}</Th><Th>{t("Date")}</Th></tr></thead>
            <tbody>{versions.map((v) => {
              const w = v.rules.priorityWeights;
              return (
                <tr key={v.id}>
                  <Td className="tabular-nums">{v.version}</Td><Td><Status value={v.is_active ? "active" : "archived"} label={v.is_active ? t("In use") : t("Replaced")} /></Td>
                  <Td>{t("Fit {fit}%, intent {intent}%, contact {contact}%", { fit: Math.round(w.companyFit * 100), intent: Math.round(w.buyingIntent * 100), contact: Math.round(w.contactReadiness * 100) })}</Td>
                  <Td><bdi>{v.creator_email ? personName(v.creator_name, v.creator_email) : t("Initial setup")}</bdi></Td><Td className="whitespace-nowrap">{t.dateTime(v.created_at)}</Td>
                </tr>
              );
            })}</tbody>
          </Table></TableWrap>
        </Section>
      </div>
    </>
  );
}
