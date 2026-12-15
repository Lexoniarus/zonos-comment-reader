import type { AudioOutput } from '../shared/engine-api';

/** 44.1 kHz PCM playback, adapted from Character Chronicles (MIT, Alex). */
export class StreamingAudioOutput implements AudioOutput {
  private context?: AudioContext;
  private input?: GainNode;
  private nodes: AudioNode[] = [];
  private sources = new Set<AudioBufferSourceNode>();
  private pending: Float32Array[] = [];
  private pendingSamples = 0;
  private next = 0;
  private ended = true;
  private started = false;
  private disposed = false;
  readonly sampleRate = 44100;

  private ensureContext(): AudioContext {
    if (this.disposed) throw new Error('Die Audiowiedergabe wurde beendet.');
    if (!this.context) {
      const context = new AudioContext({ latencyHint: 'interactive' });
      this.context = context;
      this.input = context.createGain();
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 12;
      compressor.ratio.value = 2;
      compressor.attack.value = 0.03;
      compressor.release.value = 0.6;
      const gain = context.createGain();
      gain.gain.value = 0.75;
      const safety = context.createWaveShaper();
      const curve = new Float32Array(65537);
      for (let i = 0; i < curve.length; i++) {
        const value = (2 * i) / (curve.length - 1) - 1;
        const magnitude = Math.abs(value);
        curve[i] =
          magnitude <= 0.8
            ? value
            : Math.sign(value) * (0.8 + 0.09 * Math.tanh((magnitude - 0.8) / 0.09));
      }
      safety.curve = curve;
      this.input.connect(compressor);
      compressor.connect(gain);
      gain.connect(safety);
      safety.connect(context.destination);
      this.nodes = [compressor, gain, safety];
    }
    return this.context;
  }

  async unlock(): Promise<void> {
    const context = this.ensureContext();
    await context.resume();
    if (context.state !== 'running') throw new Error('Bitte im Zonos-Tab einmal Audio aktivieren.');
  }

  begin(): void {
    this.stop();
    this.ensureContext();
    this.ended = false;
  }

  push(pcm: Float32Array): void {
    if (!pcm.length) return;
    if (!this.context || this.ended)
      throw new Error('Die Audiowiedergabe wurde noch nicht gestartet.');
    this.pending.push(pcm);
    this.pendingSamples += pcm.length;
    if (this.started || this.pendingSamples >= this.sampleRate * 0.12) this.flush();
  }

  private flush(): void {
    if (!this.context || !this.input) return;
    for (const pcm of this.pending) {
      const buffer = this.context.createBuffer(1, pcm.length, this.sampleRate);
      buffer.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.input);
      const start = Math.max(this.next, this.context.currentTime + 0.02);
      this.sources.add(source);
      source.onended = () => {
        this.sources.delete(source);
        source.disconnect();
      };
      source.start(start);
      this.next = start + pcm.length / this.sampleRate;
    }
    this.started ||= this.pending.length > 0;
    this.pending = [];
    this.pendingSamples = 0;
  }

  end(): void {
    this.flush();
    this.ended = true;
  }
  get finished(): boolean {
    return (
      this.ended &&
      (!this.context || this.context.currentTime >= this.next + (this.started ? 0.006 : 0))
    );
  }
  async pause(): Promise<void> {
    if (this.context?.state === 'running') await this.context.suspend();
  }
  async resume(): Promise<void> {
    await this.unlock();
  }

  stop(): void {
    for (const source of this.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
      source.disconnect();
    }
    this.sources.clear();
    this.pending = [];
    this.pendingSamples = 0;
    this.next = 0;
    this.started = false;
    this.ended = true;
  }

  async dispose(): Promise<void> {
    this.stop();
    this.disposed = true;
    this.input?.disconnect();
    for (const node of this.nodes) node.disconnect();
    if (this.context && this.context.state !== 'closed') await this.context.close();
  }
}
