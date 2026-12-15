import { ReaderController } from '../reader/controller';
import { VOICES } from '../shared/voices';
import { isVoiceMode, type EngineCommandMessage, type ReaderState } from '../shared/contracts';
import { ZonosEngine } from './zonos-engine';
import { StreamingAudioOutput } from './audio-output';
import './style.css';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let last: ReaderState | null = null;
let activating = false;
const instanceId = crypto.randomUUID();
const engine = new ZonosEngine();
const controller = new ReaderController(engine, new StreamingAudioOutput(), value => {
  last = value; render(value);
  void chrome.runtime.sendMessage({ type: 'engine:state', instanceId, state: value }).catch(() => {});
});

function render(state: ReaderState): void {
  $('status').textContent = ({ idle: 'Bereit zum Starten', loading: 'Stimmen werden geladen', ready: 'Stimmen bereit', playing: 'Wird vorgelesen', paused: 'Pausiert', error: 'Das hat nicht geklappt', 'needs-activation': 'Einmal starten, dann zurück zu YouTube' })[state.status];
  document.body.dataset.status = state.status;
  $('detail').textContent = state.message;
  const progress = $<HTMLProgressElement>('progress');
  progress.hidden = !state.progress;
  if (state.progress) { progress.value = state.progress.loaded / Math.max(1, state.progress.total); $('detail').textContent = `${state.message} ${Math.round(state.progress.loaded / 1e6)} / ${Math.round(state.progress.total / 1e6)} MB`; }
  const activate = $<HTMLButtonElement>('activate');
  activate.hidden = ['ready', 'playing', 'paused'].includes(state.status);
  activate.disabled = activating || state.status === 'loading';
  activate.textContent = state.status === 'error' ? 'Erneut versuchen' : 'Stimmen starten';
  $('transport').hidden = !state.current;
  $('pause').textContent = state.status === 'paused' ? 'Fortsetzen' : 'Pause';
  $('current').textContent = state.current ? `${state.current.author} · ${VOICES.find(v => v.id === state.currentVoice)?.label ?? ''}` : '';
  $('queue').textContent = state.queue.length ? `${state.queue.length} weitere Kommentare` : '';
}

for (const voice of VOICES) { const chip = document.createElement('span'); chip.textContent = voice.label; $('voices').append(chip); }
$('activate').addEventListener('click', () => {
  if (activating) return; activating = true;
  void controller.activate().finally(() => { activating = false; if (last) render(last); });
});
for (const action of ['pause', 'next', 'stop'] as const) $(''+action).addEventListener('click', () => {
  if (last?.sourceTabId == null || !last.videoId) return;
  void controller.command({ type: 'engine:command', command: { type: action === 'pause' && last.status === 'paused' ? 'resume' : action }, sourceTabId: last.sourceTabId, videoId: last.videoId });
});

chrome.runtime.onMessage.addListener((raw: EngineCommandMessage, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('background.js') || raw?.type !== 'engine:command') return;
  const command = raw.command;
  if (command.type === 'set-voice' && !isVoiceMode(command.mode)) return;
  void controller.command(raw).then(() => reply({ ok: true }), error => reply({ ok: false, error: String(error) }));
  return true;
});
window.addEventListener('pagehide', () => { void controller.dispose(); });
render(controller.snapshot());
void chrome.storage.local.get('voiceMode').then(data => {
  if (isVoiceMode(data.voiceMode)) {
    return controller.command({ type: 'engine:command', command: { type: 'set-voice', mode: data.voiceMode }, sourceTabId: -1, videoId: '' });
  }
}).then(async () => {
  const ready = await chrome.runtime.sendMessage({ type: 'engine:ready', instanceId });
  if (!ready?.ok) {
    $('activate').hidden = true; $('detail').textContent = ready?.error || 'Stimmen-Tab konnte nicht verbunden werden.'; return;
  }
  await chrome.runtime.sendMessage({ type: 'engine:state', instanceId, state: controller.snapshot() });
});
