export type ObaritoIdentity = {
  platformName: "OBARITO";
  assistantName: string;
  userName: string;
};

export const resolveObaritoIdentity = ({
  assistantName,
  userName,
}: {
  assistantName?: string;
  userName?: string;
}): ObaritoIdentity => ({
  platformName: "OBARITO",
  assistantName: assistantName?.trim() || "OBARITO",
  userName: userName?.trim() || "Guest",
});

export const assistantWelcome = (identity: ObaritoIdentity) =>
  identity.assistantName === "OBARITO"
    ? "What can OBARITO help you explore?"
    : `${identity.assistantName} is ready. What would you like to explore?`;
