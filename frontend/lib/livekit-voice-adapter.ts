import type { RealtimeVoiceAdapter } from "@assistant-ui/react";
import { createVoiceSession } from "@assistant-ui/react";
import {
  ParticipantKind,
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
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
import {
  PlaybackInterruptController,
  VOICE_CONTROL_ACK_TOPIC,
  VOICE_CONTROL_TOPIC,
  type PlaybackInterruptState,
} from "./voice-control";

export type LiveKitVoiceState = {
  transport: "disconnected" | "connecting" | "connected" | "reconnecting";
  microphone: "prompt" | "denied" | "granted" | "ready" | "unavailable";
  audio: "idle" | "capturing" | "speaking" | "interrupted";
  worker: "dispatching" | "joining" | "ready" | "unavailable";
  microphoneTrack: "unpublished" | "publishing" | "published" | "muted";
  endpoint: "idle" | "listening" | "assistant-speaking" | "interrupted";
  assistantAudioTracks: number;
  microphoneBytesSent: number;
  assistantBytesReceived: number;
  interruption: PlaybackInterruptState;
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
  microphoneTrack: "unpublished",
  endpoint: "idle",
  assistantAudioTracks: 0,
  microphoneBytesSent: 0,
  assistantBytesReceived: 0,
  interruption: "idle",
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
      const assistantAudioElements = new Map<RemoteTrack, HTMLAudioElement>();
      let volumeInterval: ReturnType<typeof setInterval> | undefined;
      let mediaStatsInterval: ReturnType<typeof setInterval> | undefined;
      let microphoneReady = false;
      let disconnected = false;
      let dispatched = false;
      let localWasSpeaking = false;
      let remoteWasSpeaking = false;
      let assistantInterrupted = false;
      const interruption = new PlaybackInterruptController(undefined, (state) =>
        update({ interruption: state }),
      );

      update({
        transport: "connecting",
        microphone: "prompt",
        audio: "idle",
        worker: "dispatching",
        microphoneTrack: "unpublished",
        endpoint: "listening",
        assistantAudioTracks: 0,
        microphoneBytesSent: 0,
        assistantBytesReceived: 0,
        interruption: "idle",
      });

      const attachRemoteAudio = (track: RemoteTrack) => {
        if (
          session.isDisposed() ||
          disconnected ||
          track.kind !== Track.Kind.Audio
        ) {
          return;
        }
        const element = track.attach() as HTMLAudioElement;
        element.autoplay = true;
        element.style.display = "none";
        document.body.appendChild(element);
        attachedAudioElements.add(element);
        assistantAudioElements.set(track, element);
        update({
          audio: "speaking",
          endpoint: "assistant-speaking",
          assistantAudioTracks: assistantAudioElements.size,
        });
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
        assistantAudioElements.delete(track);
        update({
          audio: microphoneReady ? "capturing" : "idle",
          endpoint: assistantAudioElements.size
            ? "assistant-speaking"
            : "listening",
          assistantAudioTracks: assistantAudioElements.size,
        });
      };

      const disconnect = () => {
        if (disconnected) return;
        disconnected = true;
        const microphone = room.localParticipant.getTrackPublication(
          Track.Source.Microphone,
        ) as LocalTrackPublication | undefined;
        microphone?.track?.stop();
        if (volumeInterval) {
          clearInterval(volumeInterval);
          volumeInterval = undefined;
        }
        if (mediaStatsInterval) {
          clearInterval(mediaStatsInterval);
          mediaStatsInterval = undefined;
        }
        for (const element of attachedAudioElements) element.remove();
        attachedAudioElements.clear();
        assistantAudioElements.clear();
        interruption.reset();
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
          microphoneTrack: "unpublished",
          endpoint: "idle",
          assistantAudioTracks: 0,
          interruption: "idle",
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
      room.on(RoomEvent.LocalTrackPublished, (publication) => {
        if (
          publication.source === Track.Source.Microphone &&
          !session.isDisposed()
        ) {
          microphoneReady = true;
          update({
            microphone: "ready",
            microphoneTrack: publication.isMuted ? "muted" : "published",
            audio: "capturing",
            endpoint: "listening",
          });
        }
      });
      room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
        if (publication.source === Track.Source.Microphone) {
          microphoneReady = false;
          update({
            microphoneTrack: "unpublished",
            ...(disconnected ? {} : { microphone: "granted" }),
            audio: "idle",
          });
        }
      });
      room.on(RoomEvent.TrackMuted, (publication, participant) => {
        if (
          participant === room.localParticipant &&
          publication.source === Track.Source.Microphone
        ) {
          update({ microphoneTrack: "muted" });
        }
      });
      room.on(RoomEvent.TrackUnmuted, (publication, participant) => {
        if (
          participant === room.localParticipant &&
          publication.source === Track.Source.Microphone
        ) {
          update({ microphoneTrack: "published" });
        }
      });
      room.on(RoomEvent.ParticipantConnected, (participant) => {
        if (disconnected || session.isDisposed()) return;
        if (participant.kind === ParticipantKind.AGENT) {
          update({ worker: "joining" });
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
      room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
        if (
          topic !== VOICE_CONTROL_ACK_TOPIC ||
          participant?.kind !== ParticipantKind.AGENT ||
          session.isDisposed() ||
          disconnected
        ) {
          return;
        }
        let value: unknown;
        try {
          value = JSON.parse(new TextDecoder().decode(payload));
        } catch {
          return;
        }
        interruption.receive(value);
      });
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        if (!microphoneReady || session.isDisposed()) return;
        const localIsSpeaking = speakers.some(
          (speaker) => speaker === room.localParticipant,
        );
        const remoteIsSpeaking = speakers.some(
          (speaker) => speaker !== room.localParticipant,
        );
        session.emitMode(remoteIsSpeaking ? "speaking" : "listening");
        if (
          localIsSpeaking &&
          !localWasSpeaking &&
          remoteIsSpeaking &&
          !assistantInterrupted
        ) {
          assistantInterrupted = true;
          for (const element of assistantAudioElements.values()) {
            element.pause();
          }
          const request = interruption.begin();
          if (request) {
            void room.localParticipant
              .publishData(new TextEncoder().encode(JSON.stringify(request)), {
                reliable: true,
                topic: VOICE_CONTROL_TOPIC,
              })
              .catch((error: unknown) => {
                interruption.fail(request.requestId);
                console.error("Voice interruption signaling failed:", error);
              });
          }
          update({
            audio: "interrupted",
            endpoint: "interrupted",
          });
        } else if (!remoteIsSpeaking) {
          assistantInterrupted = false;
          interruption.reset();
          update({
            audio: localIsSpeaking ? "capturing" : "idle",
            endpoint: "listening",
          });
        } else if (remoteIsSpeaking && !remoteWasSpeaking) {
          for (const element of assistantAudioElements.values()) {
            void element.play().catch((error: unknown) => {
              update({ audio: "interrupted", endpoint: "interrupted" });
              console.error(
                "LiveKit interrupted audio failed to resume:",
                error,
              );
            });
          }
          update({ audio: "speaking", endpoint: "assistant-speaking" });
        } else if (!assistantInterrupted) {
          update({
            audio: remoteIsSpeaking ? "speaking" : "capturing",
            endpoint: remoteIsSpeaking ? "assistant-speaking" : "listening",
          });
        }
        localWasSpeaking = localIsSpeaking;
        remoteWasSpeaking = remoteIsSpeaking;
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
          const publication = room.localParticipant.getTrackPublication(
            Track.Source.Microphone,
          ) as LocalTrackPublication | undefined;
          publication?.mute();
          update({ microphoneTrack: "muted" });
          microphoneReady = false;
          localWasSpeaking = false;
        },
        unmute: () => {
          update({ microphoneTrack: "publishing" });
          void room.localParticipant
            .setMicrophoneEnabled(true)
            .then((publication) => {
              microphoneReady = Boolean(publication);
              update({
                microphone: publication ? "ready" : "unavailable",
                microphoneTrack: publication ? "published" : "unpublished",
                endpoint: publication ? "listening" : "idle",
                audio: publication ? "capturing" : "idle",
              });
            })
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
        update({ microphoneTrack: "publishing" });
        const publication = await room.localParticipant.setMicrophoneEnabled(
          true,
          {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        );
        microphoneReady = Boolean(publication);
        update({
          microphone: publication ? "granted" : "unavailable",
          microphoneTrack: publication ? "published" : "unpublished",
        });
        if (!publication) {
          throw new Error("The microphone track could not be published.");
        }
        if (session.isDisposed()) return controls;
        await room.startAudio();
        if (session.isDisposed()) return controls;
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
        mediaStatsInterval = setInterval(() => {
          void (async () => {
            if (session.isDisposed() || disconnected) return;
            const microphone = room.localParticipant.getTrackPublication(
              Track.Source.Microphone,
            ) as LocalTrackPublication | undefined;
            const localReport = await microphone?.track
              ?.getRTCStatsReport()
              .catch(() => undefined);
            let microphoneBytesSent = 0;
            localReport?.forEach((value) => {
              if (
                value.type === "outbound-rtp" &&
                typeof value.bytesSent === "number"
              ) {
                microphoneBytesSent += value.bytesSent;
              }
            });
            let assistantBytesReceived = 0;
            await Promise.all(
              [...assistantAudioElements.keys()].map(async (track) => {
                const report = await track
                  .getRTCStatsReport()
                  .catch(() => undefined);
                report?.forEach((value) => {
                  if (
                    value.type === "inbound-rtp" &&
                    typeof value.bytesReceived === "number"
                  ) {
                    assistantBytesReceived += value.bytesReceived;
                  }
                });
              }),
            );
            if (session.isDisposed() || disconnected) return;
            update({ microphoneBytesSent, assistantBytesReceived });
          })();
        }, 1000);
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
