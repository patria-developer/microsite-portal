export type Action =
  | "site.view"
  | "site.create"
  | "version.upload"
  | "preview.create"
  | "version.publish"
  | "site.offline"
  | "site.delete"
  | "team.manage"
  | "settings.manage"
  | "activity.view"
  | "account.password";

export type Actor = { role: "owner" | "member"; canPrepare: boolean; canPublish: boolean } | null;

/** What a member needs for each action. The owner may do all of them. */
const NEEDS: Record<Action, "membership" | "prepare" | "publish" | "either" | "owner"> = {
  "site.view": "membership",
  "activity.view": "membership",
  "account.password": "membership",
  "site.create": "prepare",
  "version.upload": "prepare",
  "preview.create": "either",
  "version.publish": "publish",
  "site.offline": "owner",
  "site.delete": "owner",
  "team.manage": "owner",
  "settings.manage": "owner",
};

export function can(actor: Actor, action: Action): boolean {
  if (!actor || !Object.hasOwn(NEEDS, action)) return false;
  if (actor.role === "owner") return true;
  if (actor.role !== "member") return false;
  switch (NEEDS[action]) {
    case "membership":
      return true;
    case "prepare":
      return actor.canPrepare;
    case "publish":
      return actor.canPublish;
    case "either":
      return actor.canPrepare || actor.canPublish;
    default:
      return false;
  }
}

export function refusalMessage(action: Action): string {
  const need = NEEDS[action];
  const permission = need === "either" ? "the prepare or the publish" : need === "prepare" || need === "publish" ? `the ${need}` : null;
  return permission ? `You need ${permission} permission to do this. Ask the portal owner.` : "Only the portal owner can do this.";
}

/** What a person may do, in the words of the team and account pages. */
export const PERMISSION_WORDS = {
  owner: "Owner, all permissions",
  prepare: "Prepare: upload and preview",
  publish: "Publish: preview, publish and restore",
  none: "You have no permission to prepare or publish. Ask the portal owner.",
} as const;

export function permissionLines(actor: NonNullable<Actor>): string[] {
  if (actor.role === "owner") return [PERMISSION_WORDS.owner];
  const lines: string[] = [];
  if (actor.canPrepare) lines.push(PERMISSION_WORDS.prepare);
  if (actor.canPublish) lines.push(PERMISSION_WORDS.publish);
  return lines.length ? lines : [PERMISSION_WORDS.none];
}
