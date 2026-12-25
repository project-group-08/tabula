import type { UserSummary } from "@tabula/contracts/common";

type UserRecord = { id: number; username: string | null };

export function toUserSummary(user: UserRecord): UserSummary {
  return { id: user.id, name: user.username ?? "Участник" };
}
