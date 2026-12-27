import type { RealtimeVoiceAdapter } from "@assistant-ui/react";
import { createVoiceSession } from "@assistant-ui/react";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
  type RoomOptions,
} from "livekit-client";
import type { LiveKitCredentials } from "./voice-credentials";

export type LiveKitVoiceAdapterOptions = {
  credentials: () => Promise<LiveKitCredentials>;
  roomOptions?: RoomOptions;
};

export class LiveKitVoiceAdapter implements RealtimeVoiceAdapter {
  constructor(private readonly options: LiveKitVoiceAdapterOptions) {}

  connect(options: {
    abortSignal?: AbortSignal;
  }): RealtimeVoiceAdapter.Session {
    return createVoiceSession(options, async (session) => {
      const room = new Room(this.options.roomOptions);
      const attachedAudioElements = new Set<HTMLMediaElement>();
      let volumeInterval: ReturnType<typeof setInterval> | undefined;
      let microphoneReady = false;
      let disconnected = false;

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
        void element.play().catch((error: unknown) => {
          if (session.isDisposed() || disconnected) return;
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
      room.on(RoomEvent.Disconnected, () => {
        if (!session.isDisposed()) session.end("finished");
        disconnect();
      });
      room.on(RoomEvent.MediaDevicesError, (error) => {
        if (!session.isDisposed()) session.end("error", error);
        disconnect();
      });
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        if (!microphoneReady || session.isDisposed()) return;
        const remoteIsSpeaking = speakers.some(
          (speaker) => speaker !== room.localParticipant,
        );
        session.emitMode(remoteIsSpeaking ? "speaking" : "listening");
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
        const { url, token } = await this.options.credentials();
        if (session.isDisposed()) return controls;
        await room.connect(url, token);
        if (session.isDisposed()) return controls;
        await room.localParticipant.setMicrophoneEnabled(true);
        if (session.isDisposed()) return controls;
        await room.startAudio();
        if (session.isDisposed()) return controls;
        microphoneReady = true;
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
        if (!session.isDisposed()) session.end("error", error);
        disconnect();
        throw error;
      }
    });
  }
}
