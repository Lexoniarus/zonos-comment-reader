import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { encodePcmWav } from './wav';

interface AudioClip {
  samples: number;
  sumSquares: number;
  scheduled: number;
  ended: number;
  chunks: number[][];
}
interface AudioCapture {
  clips: Record<string, AudioClip>;
  order: string[];
}
type AudioWindow = typeof window & { __zcrAudio: AudioCapture };

/** Measure playback while forwarding calls unchanged to native audio methods. */
export function observePlayedAudio(): void {
  const scope = window as AudioWindow;
  scope.__zcrAudio = { clips: {}, order: [] };
  const currentClip = () => {
    const capture = scope.__zcrAudio;
    const label = document.getElementById('current')?.textContent ?? '';
    if (!capture.clips[label]) {
      capture.order.push(label);
      capture.clips[label] = { samples: 0, sumSquares: 0, scheduled: 0, ended: 0, chunks: [] };
    }
    return capture.clips[label];
  };
  const copy = AudioBuffer.prototype.copyToChannel;
  AudioBuffer.prototype.copyToChannel = function (
    source: Float32Array<ArrayBuffer>,
    channel: number,
    start?: number,
  ) {
    const clip = currentClip();
    clip.samples += source.length;
    for (const sample of source) clip.sumSquares += sample * sample;
    clip.chunks.push(Array.from(source));
    return copy.call(this, source, channel, start);
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
    // Speaker-reference decoding is a model input, not playback of selected comments.
    if (this.context instanceof OfflineAudioContext) return start.apply(this, args);
    const clip = currentClip();
    clip.scheduled++;
    this.addEventListener(
      'ended',
      () => {
        clip.ended++;
      },
      { once: true },
    );
    return start.apply(this, args);
  };
}

export async function resetAudioCapture(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as AudioWindow).__zcrAudio = { clips: {}, order: [] };
  });
}

export async function readAudioSummary(page: Page) {
  return page.evaluate(() => {
    const capture = (window as AudioWindow).__zcrAudio;
    const metrics = capture.order.map((label) => {
      const clip = capture.clips[label];
      return {
        label,
        samples: clip.samples,
        seconds: clip.samples / 44100,
        rms: Math.sqrt(clip.sumSquares / clip.samples),
        scheduled: clip.scheduled,
        ended: clip.ended,
      };
    });
    return {
      order: capture.order,
      metrics,
      samples: metrics.reduce((sum, clip) => sum + clip.samples, 0),
    };
  });
}

export async function expectCompletedPlayback(page: Page) {
  await expect
    .poll(
      async () => {
        const summary = await readAudioSummary(page);
        return (
          summary.metrics.length > 0 &&
          summary.metrics.every((clip) => clip.ended === clip.scheduled)
        );
      },
      { timeout: 5000 },
    )
    .toBe(true);
  const summary = await readAudioSummary(page);
  expect(summary.metrics.length).toBeGreaterThan(0);
  for (const clip of summary.metrics) {
    expect(clip.samples).toBeGreaterThan(4410);
    expect(clip.rms).toBeGreaterThan(0.001);
    expect(clip.scheduled).toBeGreaterThan(0);
    expect(clip.ended).toBe(clip.scheduled);
  }
  return summary;
}

/** Write evidence separately from its assertions and from WAV encoding. */
export async function saveAudioEvidence(page: Page, directory: string, prefix: string) {
  const capture = await page.evaluate(() => (window as AudioWindow).__zcrAudio);
  const summary = await readAudioSummary(page);
  await writeFile(join(directory, `${prefix}-observed.json`), JSON.stringify(summary, null, 2));
  const metrics = [];
  for (const clip of summary.metrics) {
    const filename = `${prefix}-${clip.label.replace(/[^a-z0-9]+/gi, '-')}.wav`;
    await writeFile(join(directory, filename), encodePcmWav(capture.clips[clip.label].chunks));
    metrics.push({ ...clip, filename });
  }
  return { order: summary.order, metrics };
}
