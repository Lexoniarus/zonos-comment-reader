import type { VoiceId } from './contracts';

export interface SpeechEngine {
  initialize(progress: (loaded: number, total: number) => void): Promise<void>;
  stream(text: string, voice: VoiceId, signal: AbortSignal): AsyncIterable<Float32Array>;
  dispose(): void;
}

export interface AudioOutput {
  unlock(): Promise<void>;
  begin(): void;
  push(pcm: Float32Array): void;
  end(): void;
  readonly finished: boolean;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): void;
  dispose(): Promise<void>;
}
