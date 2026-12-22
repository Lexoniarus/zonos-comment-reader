import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReaderController } from '../../src/reader/controller';
import { splitText, spokenText } from '../../src/reader/text';
import type { CommentItem, ReaderCommand, ReaderState, VoiceId } from '../../src/shared/contracts';
import type { AudioOutput, SpeechEngine } from '../../src/shared/engine-api';

const comment = (id: string, authorKey = id, videoId = 'video1'): CommentItem => ({
  id,
  authorKey,
  videoId,
  author: authorKey,
  text: `Kommentar ${id}.`,
});
class FakeAudio implements AudioOutput {
  finished = true;
  paused = false;
  samples: number[] = [];
  async unlock() {}
  begin() {
    this.finished = false;
  }
  push(pcm: Float32Array) {
    this.samples.push(...pcm);
  }
  end() {
    this.finished = true;
  }
  async pause() {
    this.paused = true;
  }
  async resume() {
    this.paused = false;
  }
  stop() {
    this.finished = true;
    this.paused = false;
  }
  async dispose() {}
}
class FakeEngine implements SpeechEngine {
  calls: Array<{ text: string; voice: VoiceId }> = [];
  async initialize(progress: (loaded: number, total: number) => void) {
    progress(10, 10);
  }
  async *stream(text: string, voice: VoiceId, signal: AbortSignal) {
    signal.throwIfAborted();
    this.calls.push({ text, voice });
    yield new Float32Array([0.1]);
  }
  dispose() {}
}

describe('reader lifecycle and queue', () => {
  let engine: FakeEngine, audio: FakeAudio, controller: ReaderController, states: ReaderState[];
  const command = (value: ReaderCommand) => controller.command(value);
  beforeEach(() => {
    vi.useFakeTimers();
    engine = new FakeEngine();
    audio = new FakeAudio();
    states = [];
    controller = new ReaderController(engine, audio, (state) => states.push(state));
  });
  afterEach(async () => {
    await controller.dispose();
    vi.useRealTimers();
  });
  it.each(['play', 'enqueue'] as const)(
    'owns comments accepted through %s independently of caller objects',
    async (type) => {
      const input = comment('original');
      const expected = { ...input };
      await command({ type, comments: [input] });
      const revision = controller.snapshot().revision;
      input.id = 'changed';
      input.authorKey = 'another-author';
      input.text = 'Extern nachträglich geändert.';
      const snapshot = controller.snapshot();
      expect(snapshot.queue).toEqual([expected]);
      expect(snapshot.revision).toBe(revision);
      snapshot.queue[0].text = 'Changed snapshot';
      await controller.activate();
      await vi.advanceTimersByTimeAsync(10);
      expect(engine.calls[0].text).toBe(expected.text);
    },
  );
  it('appends comments from another video without replacing the existing queue', async () => {
    await command({ type: 'enqueue', comments: [comment('a')] });
    await command({ type: 'enqueue', comments: [comment('a', 'other', 'video2')] });
    await command({ type: 'enqueue', comments: [comment('a', 'other', 'video2')] });
    expect(controller.snapshot().queue.map((item) => `${item.videoId}:${item.id}`)).toEqual([
      'video1:a',
      'video2:a',
    ]);
  });
  it('queues before one-time audio activation without downloading or speaking', async () => {
    await command({ type: 'play', comments: [comment('a')] });
    expect(controller.snapshot().status).toBe('needs-activation');
    expect(engine.calls).toHaveLength(0);
    await controller.activate();
    await vi.advanceTimersByTimeAsync(10);
    expect(engine.calls).toHaveLength(1);
    expect(controller.snapshot().status).toBe('ready');
  });
  it('rotates six voices and preserves one author across replies and stop', async () => {
    await controller.activate();
    await command({
      type: 'play',
      comments: [
        comment('a'),
        comment('b'),
        comment('a-reply', 'a'),
        ...['c', 'd', 'e', 'f', 'g'].map((id) => comment(id)),
      ],
    });
    await vi.advanceTimersByTimeAsync(4000);
    expect(engine.calls.map((c) => c.voice)).toEqual([
      'liesel',
      'wolfgang',
      'liesel',
      'sakura',
      'imogen',
      'rupert',
      'wyatt',
      'liesel',
    ]);
    await command({ type: 'stop' });
    await command({ type: 'play', comments: [comment('b-again', 'b')] });
    await vi.advanceTimersByTimeAsync(10);
    expect(engine.calls.at(-1)?.voice).toBe('wolfgang');
  });
  it('ignores duplicate comments and all-URL empty speech', async () => {
    await command({
      type: 'enqueue',
      comments: [comment('a'), comment('a'), { ...comment('url'), text: 'https://example.com' }],
    });
    expect(controller.snapshot().queue.map((c) => c.id)).toEqual(['a']);
  });
  it.each(['playing', 'paused'] as const)(
    'keeps %s audio intact when a URL-only comment is selected',
    async (status) => {
      audio.end = () => {
        audio.finished = false;
      };
      await controller.activate();
      await command({ type: 'play', comments: [comment('a')] });
      await vi.advanceTimersByTimeAsync(1);
      if (status === 'paused') await command({ type: 'pause' });
      await command({
        type: 'play',
        comments: [{ ...comment('url'), text: 'https://example.com' }],
      });
      expect(controller.snapshot()).toMatchObject({
        status,
        current: { id: 'a' },
        message: 'Dieser Kommentar enthält keinen vorlesbaren Text.',
      });
      expect(audio.paused).toBe(status === 'paused');
    },
  );
  it('stops the shared queue without a video or tab owner', async () => {
    await command({ type: 'play', comments: [comment('a')] });
    await command({ type: 'stop' });
    expect(controller.snapshot().queue).toHaveLength(0);
  });
  it('preserves author voices across videos and keeps the global voice mode', async () => {
    await controller.activate();
    await command({ type: 'play', comments: [comment('a'), comment('b')] });
    await vi.advanceTimersByTimeAsync(500);
    await command({ type: 'play', comments: [comment('b', 'b', 'video2')] });
    await vi.advanceTimersByTimeAsync(10);
    expect(engine.calls.at(-1)?.voice).toBe('wolfgang');
    await command({ type: 'set-voice', mode: 'sakura' });
    await command({ type: 'play', comments: [comment('x', 'x', 'video2')] });
    await vi.advanceTimersByTimeAsync(10);
    expect(engine.calls.at(-1)?.voice).toBe('sakura');
  });
  it('drops late chunks from an aborted generation and accepts a new play', async () => {
    let release!: () => void;
    let waiting = true;
    engine.stream = async function* (text, voice) {
      this.calls.push({ text, voice });
      if (waiting) {
        waiting = false;
        await new Promise<void>((r) => {
          release = r;
        });
      }
      yield new Float32Array([0.5]);
    };
    await controller.activate();
    await command({ type: 'play', comments: [comment('old')] });
    await vi.advanceTimersByTimeAsync(1);
    await command({ type: 'stop' });
    await command({ type: 'play', comments: [comment('new')] });
    release();
    await vi.advanceTimersByTimeAsync(20);
    expect(audio.samples).toEqual([0.5]);
    expect(controller.snapshot().current).toBeNull();
    expect(engine.calls.map((c) => c.text)).toEqual(['Kommentar old.', 'Kommentar new.']);
  });
  it('keeps paused audio paused after generation finishes', async () => {
    let release!: () => void;
    engine.stream = async function* () {
      await new Promise<void>((r) => {
        release = r;
      });
      yield new Float32Array([0.1]);
    };
    await controller.activate();
    await command({ type: 'play', comments: [comment('a')] });
    await vi.advanceTimersByTimeAsync(1);
    await command({ type: 'pause' });
    release();
    await vi.advanceTimersByTimeAsync(100);
    expect(controller.snapshot().status).toBe('paused');
    expect(audio.paused).toBe(true);
    await command({ type: 'resume' });
    await vi.advanceTimersByTimeAsync(80);
    expect(controller.snapshot().status).toBe('ready');
  });
  it('clears the queue and reports generation errors', async () => {
    // biome-ignore lint/correctness/useYield: Simulate an inference failure before the first audio chunk.
    engine.stream = async function* () {
      throw new Error('Modell nicht erreichbar');
    };
    await controller.activate();
    await command({ type: 'play', comments: [comment('a'), comment('b')] });
    await vi.advanceTimersByTimeAsync(1);
    expect(controller.snapshot()).toMatchObject({
      status: 'error',
      queue: [],
      current: null,
      message: 'Modell nicht erreichbar',
    });
  });
  it('reinitializes after an engine failure when the user retries', async () => {
    const init = vi.spyOn(engine, 'initialize');
    const stream = engine.stream;
    // biome-ignore lint/correctness/useYield: Simulate a GPU failure before the first audio chunk.
    engine.stream = async function* () {
      throw new Error('GPU verloren');
    };
    await controller.activate();
    await command({ type: 'play', comments: [comment('a')] });
    await vi.advanceTimersByTimeAsync(1);
    expect(controller.snapshot().status).toBe('error');
    engine.stream = stream;
    await controller.activate();
    await command({ type: 'play', comments: [comment('b')] });
    await vi.advanceTimersByTimeAsync(1);
    expect(init).toHaveBeenCalledTimes(2);
    expect(controller.snapshot().status).toBe('ready');
  });
  it('does not start the next comment when paused during the inter-comment gap', async () => {
    await controller.activate();
    await command({ type: 'play', comments: [comment('a'), comment('b')] });
    await vi.advanceTimersByTimeAsync(80);
    await command({ type: 'pause' });
    const previous = states.filter((s) => s.current?.id === 'b').length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(controller.snapshot().status).toBe('paused');
    expect(states.filter((s) => s.current?.id === 'b')).toHaveLength(previous);
    await command({ type: 'resume' });
    await vi.advanceTimersByTimeAsync(500);
    expect(controller.snapshot().status).toBe('ready');
  });
  it('preserves pause and queued audio when resume completes after a pause command', async () => {
    await controller.activate();
    await command({ type: 'play', comments: [comment('a'), comment('b')] });
    await vi.advanceTimersByTimeAsync(80);
    expect(controller.snapshot().current).toBeNull();
    let releaseResume!: () => void;
    const pendingResume = new Promise<void>((resolve) => {
      releaseResume = resolve;
    });
    const resume = vi.spyOn(audio, 'resume').mockImplementationOnce(async () => {
      await pendingResume;
      audio.paused = false;
    });
    const begin = vi.spyOn(audio, 'begin');
    await vi.advanceTimersByTimeAsync(500);
    expect(resume).toHaveBeenCalledOnce();
    await command({ type: 'pause' });
    expect(controller.snapshot().status).toBe('paused');
    const samples = audio.samples.slice();
    releaseResume();
    await vi.advanceTimersByTimeAsync(1000);
    expect(controller.snapshot()).toMatchObject({
      status: 'paused',
      current: null,
      queue: [comment('b')],
    });
    expect(audio.paused).toBe(true);
    expect(audio.samples).toEqual(samples);
    expect(begin).not.toHaveBeenCalled();
    await command({ type: 'resume' });
    await vi.advanceTimersByTimeAsync(500);
    expect(begin).toHaveBeenCalledOnce();
    expect(controller.snapshot()).toMatchObject({ status: 'ready', current: null, queue: [] });
  });
});

describe('spoken comment preparation', () => {
  it('preserves words, emoji and punctuation while removing only URLs/whitespace', () => {
    expect(spokenText('Hallo!\nDanke 😊 https://example.com/test Weiter.')).toBe(
      'Hallo! Danke 😊 Weiter.',
    );
  });
  it('bounds long sentences and unbroken strings without losing speech', () => {
    const text = `${'Wort '.repeat(200)}${'x'.repeat(900)} Ende.`;
    const chunks = splitText(text);
    expect(chunks.every((c) => c.length <= 400)).toBe(true);
    expect(chunks.join('').replace(/\s/g, '')).toBe(spokenText(text).replace(/\s/g, ''));
  });
});
