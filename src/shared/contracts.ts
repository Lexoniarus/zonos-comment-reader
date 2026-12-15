import { isVoiceMode, VOICE_IDS, type VoiceId, type VoiceMode } from './voices';

export type { VoiceId, VoiceMode, VoicePreset } from './voices';
export { isVoiceMode, VOICE_IDS } from './voices';

export interface CommentItem {
  id: string;
  videoId: string;
  authorKey: string;
  author: string;
  text: string;
}

export type ReaderCommand =
  | { type: 'play'; comments: CommentItem[] }
  | { type: 'enqueue'; comments: CommentItem[] }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'next' }
  | { type: 'stop' }
  | { type: 'set-voice'; mode: VoiceMode };

export type ReaderStatus =
  'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'error' | 'needs-activation';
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
    status: 'idle',
    message: 'Bereit zum Vorlesen.',
    current: null,
    currentVoice: null,
    queue: [],
    sourceTabId: null,
    videoId: null,
    voiceMode: 'varied',
    progress: null,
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
export type ReaderReply =
  { ok: true; tabId?: number; state?: ReaderState } | { ok: false; error: string };

export function isReaderReply(value: unknown): value is ReaderReply {
  if (!value || typeof value !== 'object' || !('ok' in value)) return false;
  if (value.ok === false) return 'error' in value && typeof value.error === 'string';
  return (
    value.ok === true &&
    (!('tabId' in value) || typeof value.tabId === 'number') &&
    (!('state' in value) || isReaderState(value.state))
  );
}

export function isCommentItem(value: unknown): value is CommentItem {
  if (!value || typeof value !== 'object') return false;
  return ['id', 'videoId', 'authorKey', 'author', 'text'].every(
    (key) => key in value && typeof (value as Record<string, unknown>)[key] === 'string',
  );
}

export function isReaderState(value: unknown): value is ReaderState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Record<string, unknown>;
  return (
    typeof state.revision === 'number' &&
    Number.isSafeInteger(state.revision) &&
    state.revision >= 0 &&
    ['idle', 'loading', 'ready', 'playing', 'paused', 'error', 'needs-activation'].includes(
      String(state.status),
    ) &&
    typeof state.message === 'string' &&
    (state.current === null || isCommentItem(state.current)) &&
    (state.currentVoice === null || VOICE_IDS.some((id) => id === state.currentVoice)) &&
    Array.isArray(state.queue) &&
    state.queue.every(isCommentItem) &&
    (state.sourceTabId === null || typeof state.sourceTabId === 'number') &&
    (state.videoId === null || typeof state.videoId === 'string') &&
    isVoiceMode(state.voiceMode) &&
    (state.progress === null ||
      (!!state.progress &&
        typeof state.progress === 'object' &&
        'loaded' in state.progress &&
        typeof state.progress.loaded === 'number' &&
        'total' in state.progress &&
        typeof state.progress.total === 'number'))
  );
}
export const STATE_STORAGE_KEY = 'readerState';
