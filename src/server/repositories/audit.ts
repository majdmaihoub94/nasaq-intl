import type { Tx } from "@/server/db/client";

export async function audit(
  tx: Tx,
  entry: { organisationId: string; actorId: string | null; action: string; entityType: string; entityId?: string | null; details?: Record<string, unknown> },
) {
  await tx.insertInto("audit_logs").values({
    organisation_id: entry.organisationId, actor_id: entry.actorId, action: entry.action,
    entity_type: entry.entityType, entity_id: entry.entityId ?? null, details: JSON.stringify(entry.details ?? {}),
  }).execute();
}

export async function recordActivity(
  tx: Tx,
  entry: { organisationId: string; companyId: string; actorId: string | null; type: string; summary: string },
) {
  await tx.insertInto("activities").values({
    organisation_id: entry.organisationId, company_id: entry.companyId, actor_id: entry.actorId, type: entry.type, summary: entry.summary,
  }).execute();
}
