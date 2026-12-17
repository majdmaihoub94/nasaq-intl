import { AppError } from "@/server/errors";
import type { MemberRole } from "@/server/db/types";

export interface Actor {
  userId: string;
  organisationId: string;
  role: MemberRole;
  email: string;
  name: string | null;
}

/** RLS enforces the same boundaries. Keep both in step. */
const MATRIX = {
  "campaigns.create": ["admin", "manager", "salesperson"],
  "campaigns.manage_any": ["admin", "manager"],
  "imports.create": ["admin", "manager", "salesperson"],
  "results.review": ["admin", "manager", "salesperson"],
  "companies.claim": ["admin", "manager", "salesperson"],
  "companies.edit_any": ["admin", "manager"],
  "companies.assign": ["admin", "manager"],
  "companies.delete": ["admin"],
  "research.bulk": ["admin", "manager"],
  "scoring.manage": ["admin", "manager"],
  "duplicates.resolve": ["admin", "manager"],
  "segments.manage": ["admin", "manager"],
  "jobs.manage_any": ["admin", "manager"],
  "contacts.search": ["admin", "manager", "salesperson"],
  "tasks.assign": ["admin", "manager"],
  "pipeline.view_all": ["admin", "manager", "salesperson"],
  "suppression.remove": ["admin"],
  "personal_data.manage": ["admin"],
  "members.manage": ["admin"],
  "providers.manage": ["admin"],
  "organisation.manage": ["admin"],
  "audit.read": ["admin"],
} as const satisfies Record<string, readonly MemberRole[]>;

export type Permission = keyof typeof MATRIX;

export const can = (actor: Pick<Actor, "role">, permission: Permission): boolean =>
  (MATRIX[permission] as readonly MemberRole[]).includes(actor.role);

export function authorise(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw new AppError("forbidden", "Your role does not allow this.");
}
