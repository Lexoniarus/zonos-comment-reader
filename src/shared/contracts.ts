export interface CommentItem {
  id: string;
  videoId: string;
  authorKey: string;
  author: string;
  text: string;
}

export const VOICE_IDS = ['liesel', 'wolfgang', 'sakura', 'imogen', 'rupert', 'wyatt'] as const;
export type VoiceId = (typeof VOICE_IDS)[number];
export type VoiceMode = 'varied' | VoiceId;
export function isVoiceMode(value: unknown): value is VoiceMode {
  return value === 'varied' || (typeof value === 'string' && (VOICE_IDS as readonly string[]).includes(value));
}
export interface VoicePreset {
  id: VoiceId;
  label: string;
  speakerId: string;
}

export type ReaderCommand =
  | { type: 'play'; comments: CommentItem[] }
  | { type: 'enqueue'; comments: CommentItem[] }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'next' }
  | { type: 'stop' }
  | { type: 'set-voice'; mode: VoiceMode };

export type ReaderStatus = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'error' | 'needs-activation';
export interface ReaderState {
  revision: number;
  status: ReaderStatus;
  message: string;
  current: CommentItem | null;
  currentVoice: VoiceId | null;
  queue: CommentItem[];
  sourceTabId: number | null;
  videoId: string | null;
  voiceMode: VoiceMode;
  progress: { loaded: number; total: number } | null;
}

export function initialState(): ReaderState {
  return {
    revision: 0,
    status: 'idle', message: 'Bereit zum Vorlesen.', current: null, currentVoice: null,
    queue: [], sourceTabId: null, videoId: null, voiceMode: 'varied', progress: null,
  };
}

export interface EngineCommandMessage {
  type: 'engine:command';
  command: ReaderCommand;
  sourceTabId: number;
  videoId: string;
}
export type ContentRequest =
  | { type: 'reader:command'; command: ReaderCommand }
  | { type: 'reader:get-state' }
  | { type: 'reader:open-engine' }
  | { type: 'reader:navigated'; videoId: string | null };
export type EngineRequest =
  | { type: 'engine:ready'; instanceId: string }
  | { type: 'engine:state'; instanceId: string; state: ReaderState };
export interface ReaderReply {
  ok: boolean;
  tabId?: number;
  state?: ReaderState;
  error?: string;
}
export const STATE_STORAGE_KEY = 'readerState';
