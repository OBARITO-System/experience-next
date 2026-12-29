export const VOICE_CONTROL_TOPIC = "obarito.voice.control.v1";
export const VOICE_CONTROL_ACK_TOPIC = "obarito.voice.control.ack.v1";

export type PlaybackInterruptRequest = {
  schemaVersion: "1.0.0";
  kind: "playback_interrupt";
  requestId: string;
};

export type PlaybackInterruptAck =
  | {
      schemaVersion: "1.0.0";
      kind: "playback_interrupt_ack";
      requestId: string;
      status: "interrupted" | "idle";
    }
  | {
      schemaVersion: "1.0.0";
      kind: "playback_interrupt_ack";
      requestId: string;
      status: "rejected";
      error: string;
    };

export type PlaybackInterruptState =
  | "idle"
  | "sending"
  | "acknowledged"
  | "rejected"
  | "failed";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isRequestId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128;

export const createPlaybackInterruptRequest = (
  requestId = crypto.randomUUID(),
): PlaybackInterruptRequest => ({
  schemaVersion: "1.0.0",
  kind: "playback_interrupt",
  requestId,
});

export class PlaybackInterruptController {
  private state: PlaybackInterruptState = "idle";
  private requestId: string | undefined;
  private readonly createRequestId: () => string;
  private readonly onState:
    | ((state: PlaybackInterruptState) => void)
    | undefined;

  constructor(
    createRequestId: () => string = () => crypto.randomUUID(),
    onState?: (state: PlaybackInterruptState) => void,
  ) {
    this.createRequestId = createRequestId;
    this.onState = onState;
  }

  begin(): PlaybackInterruptRequest | undefined {
    if (this.state !== "idle") return;
    const request = createPlaybackInterruptRequest(this.createRequestId());
    this.requestId = request.requestId;
    this.setState("sending");
    return request;
  }

  receive(value: unknown): "acknowledged" | "rejected" | undefined {
    const ack = readPlaybackInterruptAck(value);
    if (!ack || ack.requestId !== this.requestId || this.state !== "sending") {
      return;
    }
    const nextState = ack.status === "rejected" ? "rejected" : "acknowledged";
    this.setState(nextState);
    return nextState;
  }

  fail(requestId: string): "failed" | undefined {
    if (requestId !== this.requestId || this.state !== "sending") return;
    this.setState("failed");
    return "failed";
  }

  reset() {
    this.requestId = undefined;
    this.setState("idle");
  }

  private setState(state: PlaybackInterruptState) {
    this.state = state;
    this.onState?.(state);
  }
}

export const readPlaybackInterruptAck = (
  value: unknown,
): PlaybackInterruptAck | undefined => {
  if (
    !isRecord(value) ||
    value.schemaVersion !== "1.0.0" ||
    value.kind !== "playback_interrupt_ack" ||
    !isRequestId(value.requestId)
  ) {
    return;
  }
  if (value.status === "interrupted" || value.status === "idle") {
    return {
      schemaVersion: "1.0.0",
      kind: "playback_interrupt_ack",
      requestId: value.requestId,
      status: value.status,
    };
  }
  if (
    value.status === "rejected" &&
    typeof value.error === "string" &&
    value.error.length > 0 &&
    value.error.length <= 128
  ) {
    return {
      schemaVersion: "1.0.0",
      kind: "playback_interrupt_ack",
      requestId: value.requestId,
      status: "rejected",
      error: value.error,
    };
  }
};
