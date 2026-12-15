import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreamingAudioOutput } from '../../src/engine/audio-output';

class NodeStub {
  connect = vi.fn();
  disconnect = vi.fn();
}
class SourceStub extends NodeStub {
  buffer?: { duration: number };
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}
class ContextStub {
  currentTime = 0;
  state: AudioContextState = 'suspended';
  destination = new NodeStub();
  sources: SourceStub[] = [];
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  createGain() {
    return Object.assign(new NodeStub(), { gain: { value: 1 } });
  }
  createDynamicsCompressor() {
    return Object.assign(new NodeStub(), {
      threshold: {},
      knee: {},
      ratio: {},
      attack: {},
      release: {},
    });
  }
  createWaveShaper() {
    return Object.assign(new NodeStub(), { curve: null });
  }
  createBuffer(_channels: number, length: number, rate: number) {
    return { duration: length / rate, copyToChannel: vi.fn() };
  }
  createBufferSource() {
    const source = new SourceStub();
    this.sources.push(source);
    return source;
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('streaming audio output', () => {
  it('buffers the beginning, schedules chunks in order, and drains before completing', async () => {
    const context = new ContextStub();
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function AudioContextMock() {
        return context;
      }),
    );
    const audio = new StreamingAudioOutput();
    await audio.unlock();
    audio.begin();
    audio.push(new Float32Array(2205));
    expect(context.sources).toHaveLength(0);
    audio.push(new Float32Array(4410));
    expect(context.sources).toHaveLength(2);
    expect(context.sources[0].start).toHaveBeenCalledWith(0.02);
    expect(context.sources[1].start).toHaveBeenCalledWith(0.07);
    audio.end();
    expect(audio.finished).toBe(false);
    context.currentTime = 1;
    expect(audio.finished).toBe(true);
  });

  it('pauses the playback clock, stops every scheduled source, and releases the context', async () => {
    const context = new ContextStub();
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function AudioContextMock() {
        return context;
      }),
    );
    const audio = new StreamingAudioOutput();
    await audio.unlock();
    audio.begin();
    audio.push(new Float32Array(44100));
    await audio.pause();
    expect(context.state).toBe('suspended');
    await audio.resume();
    expect(context.state).toBe('running');
    audio.stop();
    expect(context.sources[0].stop).toHaveBeenCalledTimes(1);
    expect(context.sources[0].disconnect).toHaveBeenCalledTimes(1);
    expect(audio.finished).toBe(true);
    await audio.dispose();
    expect(context.close).toHaveBeenCalledTimes(1);
    await expect(audio.unlock()).rejects.toThrow('beendet');
  });
});
