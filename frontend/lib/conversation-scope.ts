export type ConversationIdentityScope = {
  kind: "guest" | "authenticated";
  id: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const conversationIdentityScope = (
  user: unknown,
): ConversationIdentityScope => {
  if (!isRecord(user)) return { kind: "guest", id: "guest" };
  const kind = user.obaritoKind === "guest" ? "guest" : "authenticated";
  if (kind === "authenticated") {
    const id = user.id ?? user.userId;
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      id.length > 160 ||
      !/^[A-Za-z0-9._:@-]+$/.test(id)
    ) {
      throw new Error(
        "The authenticated account has no stable scope identifier.",
      );
    }
    return { kind, id };
  }
  const id =
    typeof user.id === "string"
      ? user.id
      : typeof user.userId === "string"
        ? user.userId
        : "guest";
  return { kind, id };
};
