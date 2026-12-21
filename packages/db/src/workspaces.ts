import { Role, UserId, WorkspaceId } from "@studio/core";
import type { Queryable } from "./client";

export { LOCAL_OWNER_USER_ID, LOCAL_WORKSPACE_ID, forWorkspace } from "./client";

/**
 * Tables intentionally outside strict single-workspace row tenancy (decision 1).
 * The catalog coverage test fails if any other table lacks `workspace_id NOT NULL`,
 * forced row-level security, the tenant policy, or composite tenant foreign keys.
 */
export const SERVICE_TABLES = [
  "schema_migrations",
  "workspaces",
  "memberships",
  "service_flags",
  "research_windows",
  "styles",
  "quota_ledger",
] as const;

export interface Workspace {
  id: WorkspaceId;
  name: string;
  createdAt: Date;
  deletedAt: Date | null;
}

export interface Membership {
  workspaceId: WorkspaceId;
  userId: UserId;
  role: Role;
}

interface WorkspaceRow {
  id: string;
  name: string;
  created_at: Date;
  deleted_at: Date | null;
}

interface MembershipRow {
  workspace_id: string;
  user_id: string;
  role: string;
}

const toWorkspace = (row: WorkspaceRow): Workspace => ({
  id: WorkspaceId.parse(row.id),
  name: row.name,
  createdAt: new Date(row.created_at),
  deletedAt: row.deleted_at ? new Date(row.deleted_at) : null,
});

const toMembership = (row: MembershipRow): Membership => ({
  workspaceId: WorkspaceId.parse(row.workspace_id),
  userId: UserId.parse(row.user_id),
  role: Role.parse(row.role),
});

/** Create a workspace row (requires an owner connection while mu3 owns user flows). */
export async function createWorkspace(
  db: Queryable,
  name: string,
  id?: WorkspaceId,
): Promise<Workspace> {
  const { rows } = id
    ? await db.query<WorkspaceRow>(
        `INSERT INTO workspaces (id, name) VALUES ($1, $2)
         RETURNING id, name, created_at, deleted_at`,
        [WorkspaceId.parse(id), name],
      )
    : await db.query<WorkspaceRow>(
        `INSERT INTO workspaces (name) VALUES ($1)
         RETURNING id, name, created_at, deleted_at`,
        [name],
      );
  return toWorkspace(rows[0]!);
}

/** Look up a workspace visible to the caller's membership context. */
export async function getWorkspace(db: Queryable, id: WorkspaceId): Promise<Workspace | undefined> {
  const { rows } = await db.query<WorkspaceRow>(
    "SELECT id, name, created_at, deleted_at FROM workspaces WHERE id = $1",
    [WorkspaceId.parse(id)],
  );
  return rows[0] ? toWorkspace(rows[0]) : undefined;
}

/** Add or update a user's role in a workspace (requires an owner connection in mu1). */
export async function addMembership(db: Queryable, membership: Membership): Promise<Membership> {
  const { rows } = await db.query<MembershipRow>(
    `INSERT INTO memberships (workspace_id, user_id, role)
     VALUES ($1, $2, $3)
     ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
     RETURNING workspace_id, user_id, role`,
    [
      WorkspaceId.parse(membership.workspaceId),
      UserId.parse(membership.userId),
      Role.parse(membership.role),
    ],
  );
  return toMembership(rows[0]!);
}

/** List memberships visible to the caller, optionally narrowed to one workspace. */
export async function listMemberships(
  db: Queryable,
  workspaceId?: WorkspaceId,
): Promise<Membership[]> {
  const { rows } = workspaceId
    ? await db.query<MembershipRow>(
        `SELECT workspace_id, user_id, role
           FROM memberships
          WHERE workspace_id = $1
          ORDER BY user_id`,
        [WorkspaceId.parse(workspaceId)],
      )
    : await db.query<MembershipRow>(
        "SELECT workspace_id, user_id, role FROM memberships ORDER BY workspace_id, user_id",
      );
  return rows.map(toMembership);
}
