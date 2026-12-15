import type { ReaderCommand, ReaderState, VoiceMode } from '../shared/contracts';
import { VOICES } from '../shared/voices';
import type { ExtractedComment } from './youtube';

interface ToolbarActions {
  command(command: ReaderCommand): void;
  openEngine(): void;
  playBatch(): void;
  readComment(element: HTMLElement, enqueue: boolean): void;
}
interface CommentControls {
  group: HTMLElement;
  id: string;
  add: HTMLButtonElement;
  dispose(): void;
}

export class ToolbarView {
  readonly element: HTMLElement;
  private readonly cleanups: (() => void)[] = [];
  private readonly controls = new Map<HTMLElement, CommentControls>();
  private readonly play: HTMLButtonElement;
  private readonly pause: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly stop: HTMLButtonElement;
  private readonly batch: HTMLButtonElement;
  private readonly setup: HTMLButtonElement;
  private readonly voices: HTMLSelectElement;
  private readonly status: HTMLElement;
  private readonly current: HTMLElement;
  private needsActivation = false;

  constructor(
    private readonly document: Document,
    private readonly actions: ToolbarActions,
  ) {
    this.element = this.createElement('section');
    this.element.dataset.zcr = 'toolbar';
    this.element.setAttribute('aria-label', 'Zonos Kommentar-Vorleser');
    this.element.append(this.createElement('h3', 'Zonos · Kommentare vorlesen', 'zcr-heading'));
    const row = this.createElement('div', undefined, 'zcr-buttons');
    this.play = this.createButton('Start', () =>
      this.needsActivation ? actions.openEngine() : actions.command({ type: 'resume' }),
    );
    this.pause = this.createButton('Pause', () => actions.command({ type: 'pause' }));
    this.next = this.createButton('Weiter', () => actions.command({ type: 'next' }));
    this.stop = this.createButton('Stoppen', () => actions.command({ type: 'stop' }));
    this.batch = this.createButton('10 geladene Kommentare', actions.playBatch);
    this.batch.title =
      'Ersetzt die Warteschlange und liest bis zu zehn bereits geladene Kommentare vor.';
    const label = this.createElement('label', 'Stimmen', 'zcr-voice-label');
    this.voices = this.createElement('select');
    this.voices.setAttribute('aria-label', 'Stimmenmodus');
    for (const voice of [{ id: 'varied', label: 'Sechs im Wechsel' }, ...VOICES]) {
      const option = this.createElement('option', voice.label);
      option.value = voice.id;
      this.voices.append(option);
    }
    this.listen(this.voices, 'change', () =>
      actions.command({ type: 'set-voice', mode: this.voices.value as VoiceMode }),
    );
    label.append(this.voices);
    row.append(this.play, this.pause, this.next, this.stop, this.batch, label);
    this.status = this.createElement('p', undefined, 'zcr-status');
    this.status.setAttribute('role', 'status');
    this.status.setAttribute('aria-live', 'polite');
    this.current = this.createElement('p', undefined, 'zcr-current');
    this.setup = this.createButton('Zonos-Tab öffnen', actions.openEngine);
    this.setup.className = 'zcr-setup';
    this.element.append(row, this.status, this.current, this.setup);
  }

  render(
    state: ReaderState,
    comments: ExtractedComment[],
    videoId: string | null | undefined,
    tabId: number | undefined,
    error: string,
  ): void {
    const relevant = !state.videoId || (state.videoId === videoId && state.sourceTabId === tabId);
    const active = relevant && Boolean(state.current || state.queue.length);
    this.needsActivation = ['needs-activation', 'error'].includes(state.status);
    this.play.textContent = this.needsActivation ? 'Einrichten' : 'Start';
    this.play.disabled = !active || state.status === 'playing' || state.status === 'loading';
    this.pause.disabled = !active || state.status !== 'playing';
    this.next.disabled = !active;
    this.stop.disabled = !active;
    this.batch.disabled = comments.length === 0;
    this.voices.value = state.voiceMode;
    this.voices.disabled = !relevant && Boolean(state.current || state.queue.length);
    const progress =
      state.progress && state.progress.total > 0
        ? ` ${Math.min(100, Math.round((100 * state.progress.loaded) / state.progress.total))} %`
        : '';
    const message = relevant
      ? state.message + progress
      : 'Ein anderes Video wird vorgelesen. „Vorlesen“ startet hier neu.';
    this.status.textContent =
      error || `${message} · ${relevant ? state.queue.length : 0} in der Warteschlange`;
    this.current.hidden = !relevant || !state.current;
    const voice = VOICES.find((entry) => entry.id === state.currentVoice);
    this.current.textContent =
      relevant && state.current
        ? `${state.current.author} · ${voice?.label ?? 'Stimme'}: ${state.current.text.slice(0, 150)}${state.current.text.length > 150 ? '…' : ''}`
        : '';
    this.setup.hidden = !error && !this.needsActivation;
    this.updateComments(comments, state, relevant);
  }

  dispose(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const control of this.controls.values()) control.dispose();
    this.controls.clear();
    this.element.remove();
  }

  private updateComments(
    comments: ExtractedComment[],
    state: ReaderState,
    relevant: boolean,
  ): void {
    const elements = new Set(comments.map((entry) => entry.element));
    for (const [element, controls] of this.controls) {
      if (!elements.has(element)) {
        controls.dispose();
        this.controls.delete(element);
      }
    }
    for (const entry of comments) {
      let controls = this.controls.get(entry.element);
      if (controls?.id !== entry.comment.id || !controls.group.isConnected) {
        controls?.dispose();
        controls = this.createCommentControls(entry);
        this.controls.set(entry.element, controls);
      }
      const queued =
        relevant &&
        (state.current?.id === entry.comment.id ||
          state.queue.some((item) => item.id === entry.comment.id));
      controls.add.disabled = Boolean(queued);
      controls.add.textContent = queued ? '✓' : '+';
      controls.add.setAttribute(
        'aria-label',
        queued
          ? 'Dieser Kommentar ist bereits in der Warteschlange'
          : `Kommentar von ${entry.comment.author} zur Warteschlange hinzufügen`,
      );
    }
  }

  private createCommentControls(entry: ExtractedComment): CommentControls {
    const group = this.createElement('div');
    group.dataset.zcr = 'comment-actions';
    const cleanups: (() => void)[] = [];
    const play = this.createButton(
      'Vorlesen',
      () => this.actions.readComment(entry.element, false),
      cleanups,
    );
    play.setAttribute('aria-label', `Kommentar von ${entry.comment.author} vorlesen`);
    const add = this.createButton(
      '+',
      () => this.actions.readComment(entry.element, true),
      cleanups,
    );
    group.append(play, add);
    (
      entry.textElement.closest('ytd-expander, ytd-text-inline-expander') ?? entry.textElement
    ).after(group);
    return {
      group,
      id: entry.comment.id,
      add,
      dispose: () => {
        for (const cleanup of cleanups) cleanup();
        group.remove();
      },
    };
  }

  private createElement<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    className?: string,
  ): HTMLElementTagNameMap[K] {
    const element = this.document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  private createButton(
    text: string,
    handler: () => void,
    cleanups = this.cleanups,
  ): HTMLButtonElement {
    const button = this.createElement('button', text);
    button.type = 'button';
    this.listen(
      button,
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        handler();
      },
      cleanups,
    );
    return button;
  }

  private listen(
    element: HTMLElement,
    event: string,
    listener: EventListener,
    cleanups = this.cleanups,
  ): void {
    element.addEventListener(event, listener);
    cleanups.push(() => element.removeEventListener(event, listener));
  }
}
