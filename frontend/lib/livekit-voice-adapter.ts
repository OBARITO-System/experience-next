import type { RealtimeVoiceAdapter } from "@assistant-ui/react";
import { createVoiceSession } from "@assistant-ui/react";
import {
  ParticipantKind,
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
  type RoomOptions,
} from "livekit-client";
import type {
  LiveKitCredentials,
  LiveKitVoiceTarget,
} from "./voice-credentials";
import {
  dispatchVoiceSession,
  isVoiceSessionAudioReady,
  readVoiceSession,
  stopVoiceSession,
} from "./voice-session";

export type LiveKitVoiceState = {
  transport: "disconnected" | "connecting" | "connected" | "reconnecting";
  microphone: "prompt" | "denied" | "granted" | "ready" | "unavailable";
  audio: "idle" | "capturing" | "speaking" | "interrupted";
  worker: "dispatching" | "joining" | "ready" | "unavailable";
};

export type LiveKitVoiceAdapterOptions = {
  credentials: (target: LiveKitVoiceTarget) => Promise<LiveKitCredentials>;
  roomOptions?: RoomOptions;
};

const initialState: LiveKitVoiceState = {
  transport: "disconnected",
  microphone: "prompt",
  audio: "idle",
  worker: "unavailable",
};

export class LiveKitVoiceAdapter implements RealtimeVoiceAdapter {
  private target: LiveKitVoiceTarget | undefined;
  private connectionId = 0;
  private state = initialState;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly options: LiveKitVoiceAdapterOptions) {}

  setTarget(target: LiveKitVoiceTarget) {
    this.target = { ...target };
  }

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private updateState(update: Partial<LiveKitVoiceState>) {
    this.state = { ...this.state, ...update };
    for (const listener of this.listeners) listener();
  }

  connect(options: {
    abortSignal?: AbortSignal;
  }): RealtimeVoiceAdapter.Session {
    const target = this.target;
    const connectionId = ++this.connectionId;
    const update = (state: Partial<LiveKitVoiceState>) => {
      if (connectionId === this.connectionId) this.updateState(state);
    };
    return createVoiceSession(options, async (session) => {
      if (!target) {
        throw new Error(
          "Start a response in the active conversation before using voice.",
        );
      }
      const room = new Room(this.options.roomOptions);
      const attachedAudioElements = new Set<HTMLMediaElement>();
      let volumeInterval: ReturnType<typeof setInterval> | undefined;
      let microphoneReady = false;
      let disconnected = false;
      let dispatched = false;

      update({
        transport: "connecting",
        microphone: "prompt",
        audio: "idle",
        worker: "dispatching",
      });

      const attachRemoteAudio = (track: RemoteTrack) => {
        if (
          session.isDisposed() ||
          disconnected ||
          track.kind !== Track.Kind.Audio
        ) {
          return;
        }
        const element = track.attach();
        element.autoplay = true;
        element.style.display = "none";
        document.body.appendChild(element);
        attachedAudioElements.add(element);
        update({ audio: "speaking", worker: "ready" });
        void element.play().catch((error: unknown) => {
          if (session.isDisposed() || disconnected) return;
          update({ audio: "interrupted" });
          session.end("error", new Error("Voice audio playback failed."));
          console.error("LiveKit audio playback failed:", error);
          disconnect();
        });
      };

      const detachRemoteAudio = (track: RemoteTrack) => {
        if (track.kind !== Track.Kind.Audio) return;
        for (const element of track.detach()) {
          element.remove();
          attachedAudioElements.delete(element);
        }
        update({
          audio: microphoneReady ? "capturing" : "idle",
        });
      };

      const disconnect = () => {
        if (disconnected) return;
        disconnected = true;
        if (volumeInterval) {
          clearInterval(volumeInterval);
          volumeInterval = undefined;
        }
        for (const element of attachedAudioElements) element.remove();
        attachedAudioElements.clear();
        if (dispatched) {
          dispatched = false;
          void stopVoiceSession(target).catch((error: unknown) => {
            console.error("Failed to stop LiveKit voice session:", error);
          });
        }
        update({
          transport: "disconnected",
          audio: "idle",
          worker: "unavailable",
        });
        try {
          void room.disconnect().catch((error: unknown) => {
            console.error("Failed to disconnect LiveKit room:", error);
          });
        } catch (error) {
          console.error("Failed to disconnect LiveKit room:", error);
        }
      };

      room.on(RoomEvent.TrackSubscribed, attachRemoteAudio);
      room.on(RoomEvent.TrackUnsubscribed, detachRemoteAudio);
      room.on(RoomEvent.ParticipantConnected, (participant) => {
        if (disconnected || session.isDisposed()) return;
        if (participant.kind === ParticipantKind.AGENT) {
          update({ worker: "ready" });
        }
      });
      room.on(RoomEvent.Reconnecting, () => {
        if (disconnected || session.isDisposed()) return;
        update({
          transport: "reconnecting",
          audio: "interrupted",
          worker: "joining",
        });
      });
      room.on(RoomEvent.Reconnected, () => {
        if (disconnected || session.isDisposed()) return;
        update({
          transport: "connected",
          audio: microphoneReady ? "capturing" : "idle",
          worker: "joining",
        });
      });
      room.on(RoomEvent.Disconnected, () => {
        if (!session.isDisposed()) session.end("finished");
        disconnect();
      });
      room.on(RoomEvent.MediaDevicesError, (error) => {
        const name = error instanceof Error ? error.name : "";
        update({
          microphone:
            name === "NotAllowedError" || name === "SecurityError"
              ? "denied"
              : "unavailable",
          audio: "interrupted",
        });
        if (!session.isDisposed()) session.end("error", error);
        disconnect();
      });
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        if (!microphoneReady || session.isDisposed()) return;
        const remoteIsSpeaking = speakers.some(
          (speaker) => speaker !== room.localParticipant,
        );
        session.emitMode(remoteIsSpeaking ? "speaking" : "listening");
        update({
          audio: remoteIsSpeaking ? "speaking" : "capturing",
        });
      });
      room.on(RoomEvent.TranscriptionReceived, (segments, participant) => {
        if (session.isDisposed()) return;
        const role =
          participant === room.localParticipant ? "user" : "assistant";
        for (const segment of segments) {
          session.emitTranscript({
            role,
            text: segment.text,
            isFinal: segment.final,
          });
        }
      });

      const controls = {
        disconnect,
        mute: () => {
          void room.localParticipant
            .setMicrophoneEnabled(false)
            .catch((error: unknown) => {
              session.end("error", error);
              disconnect();
            });
        },
        unmute: () => {
          void room.localParticipant
            .setMicrophoneEnabled(true)
            .catch((error: unknown) => {
              session.end("error", error);
              disconnect();
            });
        },
        sendText: async (text: string) => {
          await room.localParticipant.sendText(text, { topic: "lk.chat" });
        },
      };

      try {
        const { url, token } = await this.options.credentials(target);
        if (session.isDisposed()) return controls;
        await dispatchVoiceSession(target);
        dispatched = true;
        update({ worker: "joining" });
        if (session.isDisposed()) return controls;
        await room.connect(url, token);
        update({ transport: "connected", worker: "joining" });
        if (session.isDisposed()) return controls;
        await room.localParticipant.setMicrophoneEnabled(true);
        update({ microphone: "granted" });
        if (session.isDisposed()) return controls;
        await room.startAudio();
        if (session.isDisposed()) return controls;
        microphoneReady = true;
        update({ microphone: "ready", audio: "capturing" });
        const readinessDeadline = Date.now() + 30_000;
        while (!session.isDisposed() && !disconnected) {
          const voiceSession = await readVoiceSession(target);
          if (session.isDisposed() || disconnected) return controls;
          if (isVoiceSessionAudioReady(voiceSession)) {
            update({ worker: "ready" });
            break;
          }
          if (
            voiceSession.status === "stopped" ||
            Date.now() >= readinessDeadline
          ) {
            update({ worker: "unavailable", audio: "interrupted" });
            throw new Error("The voice worker did not become ready.");
          }
          await new Promise((resolve) => setTimeout(resolve, 750));
        }
        if (session.isDisposed() || disconnected) return controls;
        session.setStatus({ type: "running" });
        session.emitMode("listening");
        volumeInterval = setInterval(() => {
          if (session.isDisposed()) return;
          let level = room.localParticipant.audioLevel ?? 0;
          for (const participant of room.remoteParticipants.values()) {
            level = Math.max(level, participant.audioLevel ?? 0);
          }
          session.emitVolume(level);
        }, 100);
        return controls;
      } catch (error) {
        const name = error instanceof Error ? error.name : "";
        if (
          name === "NotAllowedError" ||
          name === "PermissionDeniedError" ||
          name === "SecurityError"
        ) {
          update({ microphone: "denied" });
        }
        if (!session.isDisposed()) session.end("error", error);
        disconnect();
        throw error;
      }
    });
  }
}
