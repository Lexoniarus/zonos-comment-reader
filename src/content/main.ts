import { initialState, type ContentRequest, type ReaderCommand, type ReaderReply, type ReaderState, type VoiceMode } from '../shared/contracts';
import { VOICES } from '../shared/voices';
import { CONTENT_STYLES } from './styles';
import { COMMENT_SELECTOR, extractComments, videoIdFromUrl, type ExtractedComment } from './youtube';

const STYLE_ID = 'zcr-content-style';
let state = initialState();
let ownTabId: number | undefined;
let currentVideoId: string | null | undefined;
let comments: ExtractedComment[] = [];
let localError = '';
let scheduled = false;
let bar: HTMLElement | null = null;
let statusText: HTMLElement;
let currentText: HTMLElement;
let playButton: HTMLButtonElement;
let pauseButton: HTMLButtonElement;
let nextButton: HTMLButtonElement;
let stopButton: HTMLButtonElement;
let batchButton: HTMLButtonElement;
let setupButton: HTMLButtonElement;
let voicesSelect: HTMLSelectElement;
const actions = new WeakMap<HTMLElement, { group: HTMLElement; id: string; play: HTMLButtonElement; add: HTMLButtonElement }>();

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function request(message: ContentRequest): Promise<void> {
  try {
    const reply = await chrome.runtime.sendMessage(message) as ReaderReply | undefined;
    if (!reply?.ok) throw new Error(reply?.error || 'Die Erweiterung antwortet nicht. Bitte YouTube neu laden.');
    localError = '';
    if (reply.tabId !== undefined) ownTabId = reply.tabId;
    if (reply.state) state = reply.state;
  } catch (error) {
    localError = error instanceof Error ? error.message : String(error);
  }
  render();
}

function command(value: ReaderCommand): void {
  void request({ type: 'reader:command', command: value });
}

function button(text: string, handler: () => void, title?: string): HTMLButtonElement {
  const node = element('button', text);
  node.type = 'button';
  if (title) node.title = title;
  node.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    handler();
  });
  return node;
}

function createBar(): HTMLElement {
  const node = element('section');
  node.dataset.zcr = 'toolbar';
  node.setAttribute('aria-label', 'Zonos Kommentar-Vorleser');
  node.append(element('h3', 'Zonos · Kommentare vorlesen', 'zcr-heading'));
  const row = element('div', undefined, 'zcr-buttons');
  playButton = button('Start', () => {
    if (['needs-activation', 'error'].includes(state.status)) void request({ type: 'reader:open-engine' });
    else command({ type: 'resume' });
  });
  pauseButton = button('Pause', () => command({ type: 'pause' }));
  nextButton = button('Weiter', () => command({ type: 'next' }));
  stopButton = button('Stoppen', () => command({ type: 'stop' }));
  batchButton = button('10 geladene Kommentare', () => {
    comments = extractComments(document, location.href);
    const selected = comments.slice(0, 10).map((entry) => entry.comment);
    if (selected.length) command({ type: 'play', comments: selected });
  }, 'Ersetzt die Warteschlange und liest bis zu zehn bereits geladene Kommentare vor.');
  const voiceLabel = element('label', 'Stimmen', 'zcr-voice-label');
  voicesSelect = element('select');
  voicesSelect.setAttribute('aria-label', 'Stimmenmodus');
  const varied = element('option', 'Sechs im Wechsel');
  varied.value = 'varied';
  voicesSelect.append(varied);
  for (const voice of VOICES) {
    const option = element('option', voice.label);
    option.value = voice.id;
    voicesSelect.append(option);
  }
  voicesSelect.addEventListener('change', () => command({ type: 'set-voice', mode: voicesSelect.value as VoiceMode }));
  voiceLabel.append(voicesSelect);
  row.append(playButton, pauseButton, nextButton, stopButton, batchButton, voiceLabel);
  statusText = element('p', undefined, 'zcr-status');
  statusText.setAttribute('role', 'status');
  statusText.setAttribute('aria-live', 'polite');
  currentText = element('p', undefined, 'zcr-current');
  setupButton = button('Zonos-Tab öffnen', () => { void request({ type: 'reader:open-engine' }); });
  setupButton.className = 'zcr-setup';
  setupButton.hidden = true;
  node.append(row, statusText, currentText, setupButton);
  return node;
}

function render(): void {
  if (!bar) return;
  const relevant = !state.videoId || (state.videoId === currentVideoId && state.sourceTabId === ownTabId);
  const busyElsewhere = !relevant && Boolean(state.current || state.queue.length);
  const active = relevant && Boolean(state.current || state.queue.length);
  const paused = state.status === 'paused';
  playButton.textContent = ['needs-activation', 'error'].includes(state.status) ? 'Einrichten' : 'Start';
  playButton.disabled = !active || state.status === 'playing' || state.status === 'loading';
  pauseButton.disabled = !active || paused || state.status !== 'playing';
  nextButton.disabled = !active;
  stopButton.disabled = !active;
  batchButton.disabled = comments.length === 0;
  voicesSelect.value = state.voiceMode;
  voicesSelect.disabled = busyElsewhere;
  const progress = state.progress && state.progress.total > 0
    ? ` ${Math.min(100, Math.round(100 * state.progress.loaded / state.progress.total))} %`
    : '';
  const message = relevant ? state.message + progress : 'Ein anderes Video wird vorgelesen. „Vorlesen“ startet hier neu.';
  statusText.textContent = localError || `${message} · ${relevant ? state.queue.length : 0} in der Warteschlange`;
  currentText.hidden = !relevant || !state.current;
  const voice = VOICES.find((entry) => entry.id === state.currentVoice);
  currentText.textContent = relevant && state.current ? `${state.current.author} · ${voice?.label ?? 'Stimme'}: ${state.current.text.slice(0, 150)}${state.current.text.length > 150 ? '…' : ''}` : '';
  setupButton.hidden = !localError && !['needs-activation', 'error'].includes(state.status);
  for (const entry of comments) {
    const action = actions.get(entry.element);
    if (!action) continue;
    const queued = relevant && (state.current?.id === entry.comment.id || state.queue.some((item) => item.id === entry.comment.id));
    action.add.disabled = Boolean(queued);
    action.add.textContent = queued ? '✓' : '+';
    action.add.setAttribute('aria-label', queued ? 'Dieser Kommentar ist bereits in der Warteschlange' : `Kommentar von ${entry.comment.author} zur Warteschlange hinzufügen`);
  }
}

function attachActions(entry: ExtractedComment): void {
  const previous = actions.get(entry.element);
  if (previous?.id === entry.comment.id && previous.group.isConnected) return;
  previous?.group.remove();
  const group = element('div');
  group.dataset.zcr = 'comment-actions';
  const readCurrent = () => extractComments(document, location.href).find((candidate) => candidate.element === entry.element)?.comment;
  const play = button('Vorlesen', () => {
    const comment = readCurrent();
    if (comment) command({ type: 'play', comments: [comment] });
  });
  play.setAttribute('aria-label', `Kommentar von ${entry.comment.author} vorlesen`);
  const add = button('+', () => {
    const comment = readCurrent();
    if (comment) command({ type: 'enqueue', comments: [comment] });
  });
  add.setAttribute('aria-label', `Kommentar von ${entry.comment.author} zur Warteschlange hinzufügen`);
  group.append(play, add);
  const body = entry.textElement.closest('ytd-expander, ytd-text-inline-expander') ?? entry.textElement;
  body.after(group);
  actions.set(entry.element, { group, id: entry.comment.id, play, add });
}

function update(): void {
  scheduled = false;
  const videoId = videoIdFromUrl(location.href);
  if (currentVideoId !== videoId) {
    currentVideoId = videoId;
    localError = '';
    void request({ type: 'reader:navigated', videoId });
  }
  if (!videoId) {
    bar?.remove();
    bar = null;
    document.querySelectorAll('[data-zcr="comment-actions"]').forEach((node) => node.remove());
    comments = [];
    return;
  }
  const host = document.querySelector<HTMLElement>('ytd-comments#comments, ytd-comments, #comments');
  if (!host) return;
  if (!bar || !bar.isConnected) {
    bar?.remove();
    bar = createBar();
    const header = host.querySelector<HTMLElement>('ytd-comments-header-renderer, #header');
    (header ?? host).prepend(bar);
  }
  comments = extractComments(host, location.href);
  comments.forEach(attachActions);
  render();
}

function scheduleUpdate(): void {
  if (scheduled) return;
  scheduled = true;
  window.setTimeout(update, 100);
}

if (!document.getElementById(STYLE_ID)) {
  const style = element('style', CONTENT_STYLES);
  style.id = STYLE_ID;
  (document.head ?? document.documentElement).append(style);
  const observer = new MutationObserver((mutations) => {
    // Player progress bars update their inline styles continuously. Only rescan
    // comments for relevant page changes, rather than on every video frame.
    if (videoIdFromUrl(location.href) !== currentVideoId) {
      scheduleUpdate();
      return;
    }
    const relevant = mutations.some((mutation) => {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      if (target?.closest('[data-zcr]')) return false;
      if (target?.closest('ytd-comments, #comments')) return true;
      if (mutation.type !== 'childList') return false;
      return [...mutation.addedNodes, ...mutation.removedNodes].some((node) =>
        node instanceof Element && !node.matches('[data-zcr]') &&
        (node.matches(`ytd-comments, #comments, ${COMMENT_SELECTOR}`) || Boolean(node.querySelector(`ytd-comments, #comments, ${COMMENT_SELECTOR}`))),
      );
    });
    if (relevant) scheduleUpdate();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'style', 'is-expanded'] });
  document.addEventListener('yt-navigate-finish', scheduleUpdate);
  window.addEventListener('popstate', scheduleUpdate);
  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (message && typeof message === 'object' && 'type' in message && message.type === 'reader:state' && 'state' in message) {
      state = message.state as ReaderState;
      render();
    }
  });
  void request({ type: 'reader:get-state' });
  scheduleUpdate();
}
