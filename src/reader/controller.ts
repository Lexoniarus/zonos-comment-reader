import {
  type CommentItem,
  type EngineCommandMessage,
  initialState,
  type ReaderState,
  type VoiceId,
} from '../shared/contracts';
import type { AudioOutput, SpeechEngine } from '../shared/engine-api';
import { VOICES } from '../shared/voices';
import { splitText } from './text';

interface Prepared {
  key: string;
  voice: VoiceId;
  promise: Promise<Float32Array[]>;
}
const key = (c: CommentItem) => `${c.videoId}:${c.id}`;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class ReaderController {
  private state = initialState();
  private authors = new Map<string, VoiceId>();
  private nextVoice = 0;
  private epoch = 0;
  private abort = new AbortController();
  private prepared: Prepared | null = null;
  private initPromise: Promise<void> | null = null;
  private initialized = false;
  private activated = false;
  private pumping = false;
  private disposed = false;

  constructor(
    private engine: SpeechEngine,
    private audio: AudioOutput,
    private emit: (state: ReaderState) => void,
  ) {}

  snapshot(): ReaderState {
    return structuredClone(this.state);
  }
  private publish(): void {
    this.state.revision++;
    this.emit(this.snapshot());
  }
  private isPaused(): boolean {
    return this.state.status === 'paused';
  }

  async activate(): Promise<void> {
    try {
      // Resume directly within the button's user gesture, before model download awaits.
      await this.audio.unlock();
      this.activated = true;
      await this.initialize();
      if (!this.state.current && !this.state.queue.length) this.state.status = 'ready';
      this.state.message = 'Stimmen bereit. Du kannst zu YouTube zurückkehren.';
      this.publish();
      this.startPump();
    } catch (error) {
      this.fail(error);
    }
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initPromise ??= (async () => {
      this.state.status = 'loading';
      this.state.message = 'Zonos wird geladen …';
      this.publish();
      await this.engine.initialize((loaded, total) => {
        this.state.progress = { loaded, total };
        this.publish();
      });
      this.initialized = true;
      this.state.progress = null;
      this.state.status = this.activated ? 'ready' : 'needs-activation';
      this.state.message = this.activated
        ? 'Stimmen bereit.'
        : 'Im Stimmen-Tab einmal Audio aktivieren.';
      this.publish();
    })().catch((error) => {
      this.initPromise = null;
      throw error;
    });
    return this.initPromise;
  }

  async command(message: EngineCommandMessage): Promise<void> {
    if (this.disposed) return;
    const { command, sourceTabId, videoId } = message;
    if (command.type === 'play' || command.type === 'enqueue') {
      const readable = command.comments.filter(
        (comment) => comment.videoId === videoId && splitText(comment.text).length > 0,
      );
      if (!readable.length) {
        if (!this.state.current && !this.state.queue.length)
          this.state.status = this.initialized ? 'ready' : 'idle';
        this.state.message = 'Dieser Kommentar enthält keinen vorlesbaren Text.';
        this.publish();
        return;
      }
      if (
        command.type === 'play' ||
        this.state.sourceTabId !== sourceTabId ||
        this.state.videoId !== videoId
      ) {
        this.cancel();
        if (this.state.sourceTabId !== sourceTabId || this.state.videoId !== videoId) {
          this.authors.clear();
          this.nextVoice = 0;
        }
        this.state.sourceTabId = sourceTabId;
        this.state.videoId = videoId;
      }
      const seen = new Set([
        ...(this.state.current ? [key(this.state.current)] : []),
        ...this.state.queue.map(key),
      ]);
      for (const comment of readable) {
        if (
          comment.videoId !== videoId ||
          !splitText(comment.text).length ||
          seen.has(key(comment))
        )
          continue;
        seen.add(key(comment));
        this.state.queue.push(comment);
      }
      if (!this.activated) {
        this.state.status = 'needs-activation';
        this.state.message = 'Bitte im Stimmen-Tab einmal „Stimmen starten“ anklicken.';
        this.publish();
        return;
      }
      this.publish();
      this.startPump();
      return;
    }
    if (command.type === 'set-voice') {
      this.state.voiceMode = command.mode;
      // The current comment keeps its voice. A mismatching prefetch is discarded
      // after it drains, so changing a setting cannot abort current speech.
      this.publish();
      return;
    }
    if (this.state.sourceTabId !== sourceTabId || this.state.videoId !== videoId) return;
    switch (command.type) {
      case 'stop':
        this.cancel();
        this.state.status = this.initialized ? 'ready' : 'idle';
        this.state.message = 'Gestoppt.';
        break;
      case 'pause':
        if (this.state.status === 'playing') {
          const epoch = this.epoch;
          await this.audio.pause();
          if (epoch !== this.epoch) return;
          this.state.status = 'paused';
          this.state.message = 'Pausiert.';
        }
        break;
      case 'resume':
        if (this.state.status === 'paused') {
          const epoch = this.epoch;
          await this.audio.resume();
          if (epoch !== this.epoch) return;
          this.state.status = 'playing';
          this.state.message = 'Wird vorgelesen …';
        } else this.startPump();
        break;
      case 'next': {
        const queued = this.state.queue.slice();
        this.cancel();
        this.state.queue = queued;
        this.state.status = this.initialized ? 'ready' : 'idle';
        this.startPump();
        break;
      }
    }
    this.publish();
  }

  private voice(comment: CommentItem): VoiceId {
    if (this.state.voiceMode !== 'varied') return this.state.voiceMode;
    let voice = this.authors.get(comment.authorKey);
    if (!voice) {
      voice = VOICES[this.nextVoice++ % VOICES.length].id;
      this.authors.set(comment.authorKey, voice);
    }
    return voice;
  }

  private cancel(): void {
    this.epoch++;
    this.abort.abort();
    this.abort = new AbortController();
    this.prepared = null;
    this.audio.stop();
    this.state.queue = [];
    this.state.current = null;
    this.state.currentVoice = null;
  }

  private startPump(): void {
    if (
      this.pumping ||
      !this.activated ||
      !this.state.queue.length ||
      this.state.status === 'paused'
    )
      return;
    this.pumping = true;
    const runEpoch = this.epoch;
    void this.pump(runEpoch)
      .catch((error) => {
        if (runEpoch === this.epoch) this.fail(error);
      })
      .finally(() => {
        this.pumping = false;
        if (this.state.status !== 'error' && !this.disposed) this.startPump();
      });
  }

  private async pump(runEpoch: number): Promise<void> {
    await this.initialize();
    while (runEpoch === this.epoch && this.state.queue.length && !this.disposed) {
      while (this.isPaused()) {
        if (runEpoch !== this.epoch || this.disposed) return;
        await sleep(40);
      }
      await this.audio.resume();
      if (runEpoch !== this.epoch || this.disposed) return;
      const comment = this.state.queue.shift();
      if (!comment) return;
      const voice = this.voice(comment);
      const signal = this.abort.signal;
      this.state.current = comment;
      this.state.currentVoice = voice;
      this.state.status = 'playing';
      this.state.message = 'Wird vorgelesen …';
      this.publish();
      this.audio.begin();
      const prepared = this.prepared;
      this.prepared = null;
      if (prepared && prepared.key === key(comment) && prepared.voice === voice) {
        const chunks = await prepared.promise;
        if (runEpoch !== this.epoch || signal.aborted) return;
        for (const pcm of chunks) this.audio.push(pcm);
      } else {
        for (const text of splitText(comment.text)) {
          for await (const pcm of this.engine.stream(text, voice, signal)) {
            if (runEpoch !== this.epoch || signal.aborted) return;
            this.audio.push(pcm);
          }
        }
      }
      if (runEpoch !== this.epoch || signal.aborted) return;
      this.audio.end();
      const next = this.state.queue[0];
      if (next && !this.isPaused()) this.prefetch(next, signal);
      while (!this.audio.finished || this.isPaused()) {
        if (runEpoch !== this.epoch || signal.aborted || this.disposed) return;
        await sleep(40);
      }
      if (runEpoch !== this.epoch) return;
      this.state.current = null;
      this.state.currentVoice = null;
      this.publish();
      if (this.state.queue.length) {
        const until = performance.now() + 400;
        while (performance.now() < until) {
          if (runEpoch !== this.epoch) return;
          await sleep(40);
        }
      }
    }
    if (runEpoch === this.epoch) {
      this.state.status = 'ready';
      this.state.message = 'Warteschlange beendet.';
      this.publish();
    }
  }

  private prefetch(comment: CommentItem, signal: AbortSignal): void {
    const voice = this.voice(comment);
    const promise = (async () => {
      const chunks: Float32Array[] = [];
      for (const text of splitText(comment.text)) {
        for await (const pcm of this.engine.stream(text, voice, signal)) {
          signal.throwIfAborted();
          chunks.push(pcm.slice());
        }
      }
      return chunks;
    })();
    const prepared = { key: key(comment), voice, promise };
    this.prepared = prepared;
    void promise.catch(() => {
      if (this.prepared === prepared) this.prepared = null;
    });
  }

  private fail(error: unknown): void {
    this.cancel();
    this.state.progress = null;
    this.state.status = 'error';
    this.engine.dispose();
    this.initialized = false;
    this.initPromise = null;
    this.activated = false;
    this.state.message = error instanceof Error ? error.message : String(error);
    this.publish();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.cancel();
    this.engine.dispose();
    await this.audio.dispose();
  }
}
