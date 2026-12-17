import { personName } from "@/lib/format";
import { can, type Actor } from "@/server/auth/permissions";
import { listMembers } from "@/server/services/admin";
import { listSegments } from "@/server/services/segments";

export async function campaignFormOptions(actor: Actor, keep?: { segmentId: string; assignedTo: string | null }) {
  const [segments, members] = await Promise.all([listSegments(actor), listMembers(actor, true)]);
  const canAssignOthers = can(actor, "companies.assign");
  return {
    canAssignOthers,
    segments: segments.filter((s) => s.is_active || s.id === keep?.segmentId).map((s) => ({ id: s.id, name: s.name, keywords: (s.keywords_en ?? 0) + (s.keywords_ar ?? 0) })),
    members: members.filter((m) => canAssignOthers || m.user_id === actor.userId || m.user_id === keep?.assignedTo).map((m) => ({ id: m.user_id, name: personName(m.full_name, m.email) })),
  };
}
