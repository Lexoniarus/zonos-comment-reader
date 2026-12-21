import type { ReaderState } from '../shared/contracts';
import { VOICES } from '../shared/voices';

interface PageActions {
  activate(): void;
  returnToYoutube(): void;
  transport(action: 'pause' | 'next' | 'stop'): void;
}
interface PageStatus {
  connected: boolean;
  supported: boolean;
  activating: boolean;
  error: string;
  hasSource: boolean;
}

export class EnginePageView {
  private readonly cleanups: (() => void)[] = [];
  private readonly chips: HTMLElement[] = [];

  constructor(
    private readonly document: Document,
    version: string,
    actions: PageActions,
  ) {
    for (const voice of VOICES) {
      const chip = document.createElement('span');
      chip.textContent = voice.label;
      this.getRequiredElement('voices').append(chip);
      this.chips.push(chip);
    }
    this.getRequiredElement('version').textContent = `v${version}`;
    this.listen('activate', actions.activate);
    this.listen('return-youtube', actions.returnToYoutube);
    for (const action of ['pause', 'next', 'stop'] as const)
      this.listen(action, () => actions.transport(action));
  }

  render(state: ReaderState, page: PageStatus): void {
    this.getRequiredElement('status').textContent = {
      idle: 'Bereit zum Starten',
      loading: 'Stimmen werden geladen',
      ready: 'Stimmen bereit',
      playing: 'Wird vorgelesen',
      paused: 'Pausiert',
      error: 'Das hat nicht geklappt',
      'needs-activation': 'Einmal starten, dann zurück zu YouTube',
    }[state.status];
    this.document.body.dataset.status = state.status;
    this.getRequiredElement('detail').textContent =
      state.status === 'idle'
        ? 'Mit „Stimmen starten“ lädst du die Stimmen und aktivierst die Wiedergabe. Du brauchst kein Konto und kein zusätzliches Programm.'
        : state.message;
    const progress = this.getRequiredElement<HTMLProgressElement>('progress');
    progress.hidden = !state.progress;
    if (state.progress) {
      progress.value = state.progress.loaded / Math.max(1, state.progress.total);
      this.getRequiredElement('detail').textContent =
        `${state.message} ${Math.round(state.progress.loaded / 1e6)} / ${Math.round(state.progress.total / 1e6)} MB`;
    }
    const ready = ['ready', 'playing', 'paused'].includes(state.status);
    const activate = this.getRequiredElement<HTMLButtonElement>('activate');
    activate.hidden = ready && page.connected;
    activate.disabled =
      (!page.connected && !page.error) ||
      !page.supported ||
      page.activating ||
      state.status === 'loading';
    activate.textContent =
      !page.connected && page.error
        ? 'Erneut verbinden'
        : state.status === 'error'
          ? 'Erneut versuchen'
          : 'Stimmen starten';
    this.getRequiredElement('transport').hidden = !state.current;
    this.getRequiredElement('pause').textContent =
      state.status === 'paused' ? 'Fortsetzen' : 'Pause';
    this.getRequiredElement('current').textContent = state.current
      ? `${state.current.author} · ${VOICES.find((voice) => voice.id === state.currentVoice)?.label ?? ''}`
      : '';
    this.getRequiredElement('queue').textContent = state.queue.length
      ? `${state.queue.length} weitere Kommentare`
      : '';
    this.getRequiredElement('return-youtube').hidden = !ready;
    this.getRequiredElement('return-youtube').textContent = page.hasSource
      ? 'Zurück zu YouTube'
      : 'YouTube öffnen';
    this.getRequiredElement('setup-step-download').classList.toggle('complete', ready);
    for (const [id, current] of [
      ['setup-step-download', !ready],
      ['setup-step-ready', ready],
    ] as const) {
      if (current) this.getRequiredElement(id).setAttribute('aria-current', 'step');
      else this.getRequiredElement(id).removeAttribute('aria-current');
    }
    if (!page.supported) {
      this.getRequiredElement('status').textContent = 'Chrome benötigt Grafikunterstützung';
      this.getRequiredElement('detail').textContent =
        'Bitte Chrome aktualisieren und die Hardwarebeschleunigung in den Chrome-Einstellungen aktivieren. Danach diesen Tab neu laden.';
    }
    if (page.error) this.getRequiredElement('detail').textContent = page.error;
  }

  dispose(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const chip of this.chips.splice(0)) chip.remove();
  }

  private getRequiredElement<T extends HTMLElement = HTMLElement>(id: string): T {
    const element = this.document.getElementById(id);
    if (!element) throw new Error(`Missing engine page element: ${id}`);
    return element as T;
  }

  private listen(id: string, listener: () => void): void {
    const element = this.getRequiredElement(id);
    element.addEventListener('click', listener);
    this.cleanups.push(() => element.removeEventListener('click', listener));
  }
}
