import configuration from '../../config/zonos.json';

export type VoiceId = keyof typeof configuration.voices;
export type VoiceMode = 'varied' | VoiceId;

export interface VoicePreset {
  readonly id: VoiceId;
  readonly label: string;
  readonly speakerId: string;
}

export const VOICE_IDS: readonly VoiceId[] = Object.freeze(
  Object.keys(configuration.voices) as VoiceId[],
);

export const VOICES: readonly VoicePreset[] = Object.freeze(
  VOICE_IDS.map((id) => Object.freeze({ id, ...configuration.voices[id] })),
);

export function isVoiceMode(value: unknown): value is VoiceMode {
  return value === 'varied' || VOICE_IDS.some((id) => id === value);
}
