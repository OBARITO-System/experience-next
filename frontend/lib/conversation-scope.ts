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
  const id =
    typeof user.id === "string"
      ? user.id
      : typeof user.userId === "string"
        ? user.userId
        : typeof user.name === "string"
          ? user.name
          : kind;
  return { kind, id };
};

