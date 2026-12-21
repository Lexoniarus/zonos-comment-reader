import { expect, it } from 'vitest';
import { encodePcmWav } from '../integration/helpers/wav';

it('encodes ordered mono samples, clipping limits and a matching WAV header', () => {
  const wav = encodePcmWav([[-1, -0.5], [], [0, 0.5, 1, 2, -2]], 22050);
  expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav.toString('ascii', 8, 16)).toBe('WAVEfmt ');
  expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
  expect(wav.readUInt16LE(20)).toBe(1);
  expect(wav.readUInt16LE(22)).toBe(1);
  expect(wav.readUInt32LE(24)).toBe(22050);
  expect(wav.readUInt32LE(28)).toBe(44100);
  expect(wav.readUInt16LE(32)).toBe(2);
  expect(wav.readUInt16LE(34)).toBe(16);
  expect(wav.toString('ascii', 36, 40)).toBe('data');
  expect(wav.readUInt32LE(40)).toBe(14);
  expect(Array.from({ length: 7 }, (_, index) => wav.readInt16LE(44 + index * 2))).toEqual([
    -32767, -16383, 0, 16384, 32767, 32767, -32767,
  ]);
});
