import configuration from '../../config/zonos.json';
import type { VoiceId } from '../shared/contracts';
import type { SpeechEngine } from '../shared/engine-api';
import { VOICES } from '../shared/voices';

export const MODELS_REVISION = configuration.modelsRevision;
export const MODELS_URL = `https://huggingface.co/${configuration.modelsRepository}/resolve/${MODELS_REVISION}/web/`;

export interface EngineInstance {
  engine: {
    init(
      progress: (p: { loaded: number; total: number }) => void,
      options: { base: string; cache: boolean },
    ): Promise<void>;
    onFatal(callback: (message: string) => void): void;
  };
  localFetch(input: string, options: RequestInit): Promise<Response>;
  dispose(): void;
}
interface EngineModule {
  createEngine(): EngineInstance;
}
interface EngineOptions {
  loadModule?: () => Promise<EngineModule>;
  gpuAvailable?: () => boolean;
}

async function loadBundledEngine(): Promise<EngineModule> {
  // This URL is always extension-local. Only model data is downloaded remotely.
  const url = chrome.runtime.getURL('vendor/zonos/engine.js');
  return import(/* @vite-ignore */ url) as Promise<EngineModule>;
}

/** Local browser inference; adapted from Character Chronicles' tested provider. */
export class ZonosEngine implements SpeechEngine {
  private instance?: EngineInstance;
  private initialization?: Promise<void>;
  private generation = 0;
  private failure?: Error;
  private readonly loadModule: () => Promise<EngineModule>;
  private readonly gpuAvailable: () => boolean;

  constructor(options: EngineOptions = {}) {
    this.loadModule = options.loadModule ?? loadBundledEngine;
    this.gpuAvailable = options.gpuAvailable ?? (() => 'gpu' in navigator);
  }

  initialize(progress: (loaded: number, total: number) => void): Promise<void> {
    if (this.initialization) return this.initialization;
    if (!this.gpuAvailable())
      return Promise.reject(
        new Error(
          'WebGPU ist nicht verfügbar. Bitte Chrome und die Hardwarebeschleunigung prüfen.',
        ),
      );
    const generation = this.generation;
    this.failure = undefined;
    this.initialization = (async () => {
      const module = await this.loadModule();
      if (generation !== this.generation) throw new DOMException('Abgebrochen', 'AbortError');
      const instance = module.createEngine();
      this.instance = instance;
      instance.engine.onFatal((message) => {
        this.failure = new Error(`Zonos: ${message}`);
      });
      await instance.engine.init((p) => progress(p.loaded, p.total), {
        base: MODELS_URL,
        cache: true,
      });
      if (this.instance !== instance || generation !== this.generation)
        throw new DOMException('Abgebrochen', 'AbortError');
      if (this.failure) throw this.failure;
    })().catch((error) => {
      if (generation === this.generation) {
        this.instance?.dispose();
        this.instance = undefined;
        this.initialization = undefined;
      }
      throw error;
    });
    return this.initialization;
  }

  async *stream(text: string, voice: VoiceId, signal: AbortSignal): AsyncIterable<Float32Array> {
    signal.throwIfAborted();
    if (this.failure) throw this.failure;
    const instance = this.instance;
    if (!instance) throw new Error('Zonos ist noch nicht bereit.');
    const preset = VOICES.find((item) => item.id === voice);
    if (!preset) throw new Error('Unbekannte Stimme.');
    const response = await instance.localFetch('/v2/generate', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        language: 'de',
        speaker_mode: 'embedding',
        speaker_embedding_id: preset.speakerId,
        stream: true,
        format: 'pcm',
        decoder: 'keep2_plain',
        laci: true,
        short_text: 'auto',
        stream_decode: 'prefix',
        stream_codebooks: 10,
        temperature: text.trim().length <= 120 ? 0.5 : 0.6,
        condition_values: { loudness: -21 },
        controls: {
          'accents_l1.deu': 1,
          'delivery.conversational': 0.5,
          'delivery.whisper': -0.5,
          'delivery.tempo': 0.25,
        },
      }),
    });
    signal.throwIfAborted();
    if (!response.ok || !response.body) {
      let detail = '';
      try {
        detail = String((await response.json()).detail ?? '').slice(0, 300);
      } catch {
        /* status is enough */
      }
      throw new Error(
        `Spracherzeugung fehlgeschlagen (${response.status})${detail ? `: ${detail}` : '.'}`,
      );
    }
    const sampleRate = response.headers.get('x-audio-sample-rate');
    if (sampleRate && sampleRate !== '44100')
      throw new Error('Zonos lieferte eine unerwartete Audio-Abtastrate.');
    const reader = response.body.getReader();
    let remainder = new Uint8Array(0);
    let samples = 0;
    const abort = () => {
      void reader.cancel(new DOMException('Abgebrochen', 'AbortError')).catch(() => {});
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      for (;;) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        signal.throwIfAborted();
        if (done) break;
        const bytes = new Uint8Array(remainder.length + value.length);
        bytes.set(remainder);
        bytes.set(value, remainder.length);
        const size = bytes.length - (bytes.length % 4);
        if (size) {
          const pcm = new Float32Array(bytes.slice(0, size).buffer);
          if (!pcm.every(Number.isFinite)) throw new Error('Zonos lieferte ungültige Audiodaten.');
          samples += pcm.length;
          yield pcm;
        }
        remainder = bytes.slice(size);
      }
      if (remainder.length) throw new Error('Unvollständiger Audioblock.');
      if (!samples) throw new Error('Zonos hat für diesen Text kein Audio erzeugt.');
    } finally {
      signal.removeEventListener('abort', abort);
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  dispose(): void {
    this.generation++;
    this.instance?.dispose();
    this.instance = undefined;
    this.initialization = undefined;
    this.failure = undefined;
  }
}
