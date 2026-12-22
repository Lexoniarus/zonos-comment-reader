import {
  type ContentRequest,
  initialState,
  isReaderReply,
  isReaderState,
  type ReaderCommand,
} from '../shared/contracts';
import contentStyles from './styles.css?inline';
import { ToolbarView } from './toolbar-view';
import {
  COMMENT_SELECTOR,
  type ExtractedComment,
  extractComments,
  videoIdFromUrl,
} from './youtube';

interface ContentEnvironment {
  document: Document;
  window: Window;
  runtime: Pick<typeof chrome.runtime, 'sendMessage' | 'onMessage'>;
  MutationObserver: typeof MutationObserver;
  getUrl?: () => string;
}

export class ContentApplication {
  private state = initialState();
  private currentVideoId: string | null | undefined;
  private comments: ExtractedComment[] = [];
  private localError = '';
  private view: ToolbarView | null = null;
  private style: HTMLElement | null = null;
  private observer: MutationObserver | null = null;
  private timer: number | undefined;
  private generation = 0;
  private started = false;
  private receivedState = 0;

  constructor(private readonly environment: ContentEnvironment) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    const { document, window, runtime, MutationObserver } = this.environment;
    document.querySelectorAll('[data-zcr], #zcr-content-style').forEach((element) => {
      element.remove();
    });
    this.style = document.createElement('style');
    this.style.id = 'zcr-content-style';
    this.style.textContent = contentStyles;
    (document.head ?? document.documentElement).append(this.style);
    this.observer = new MutationObserver(this.onMutations);
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'style', 'is-expanded'],
    });
    document.addEventListener('yt-navigate-finish', this.scheduleUpdate);
    window.addEventListener('popstate', this.scheduleUpdate);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('pageshow', this.onResume);
    window.addEventListener('focus', this.onResume);
    runtime.onMessage.addListener(this.onMessage);
    void this.request({ type: 'reader:get-state' });
    this.scheduleUpdate();
  }

  readonly dispose = (): void => {
    if (!this.started) return;
    this.started = false;
    this.generation++;
    const { document, window, runtime } = this.environment;
    this.observer?.disconnect();
    this.observer = null;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;
    document.removeEventListener('yt-navigate-finish', this.scheduleUpdate);
    window.removeEventListener('popstate', this.scheduleUpdate);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('pageshow', this.onResume);
    window.removeEventListener('focus', this.onResume);
    runtime.onMessage.removeListener(this.onMessage);
    this.view?.dispose();
    this.view = null;
    this.style?.remove();
    this.style = null;
    this.comments = [];
    this.currentVideoId = undefined;
  };

  private get url(): string {
    return this.environment.getUrl?.() ?? this.environment.window.location.href;
  }

  private async request(message: ContentRequest): Promise<void> {
    const generation = this.generation;
    const receivedState = this.receivedState;
    try {
      const reply: unknown = await this.environment.runtime.sendMessage(message);
      if (!this.started || generation !== this.generation) return;
      if (!isReaderReply(reply))
        throw new Error(
          'Die Erweiterung antwortet nicht. Bitte den Zonos-Tab öffnen und erneut versuchen.',
        );
      if (!reply.ok) throw new Error(reply.error);
      this.localError = '';
      if (reply.state && receivedState === this.receivedState) this.state = reply.state;
    } catch (error) {
      if (!this.started || generation !== this.generation) return;
      this.localError = error instanceof Error ? error.message : String(error);
    }
    this.render();
  }

  private command(command: ReaderCommand): void {
    void this.request({ type: 'reader:command', command });
  }

  private render(): void {
    this.view?.render(this.state, this.comments, this.localError);
  }

  private readonly onMessage = (message: unknown): void => {
    if (
      message &&
      typeof message === 'object' &&
      'type' in message &&
      message.type === 'reader:state' &&
      'state' in message &&
      isReaderState(message.state)
    ) {
      this.state = message.state;
      this.receivedState++;
      this.localError = '';
      this.render();
    }
  };

  private readonly onPageHide = (event: PageTransitionEvent): void => {
    // A cached document resumes without running the content bootstrap again.
    if (!event.persisted) this.dispose();
  };

  private readonly onResume = (): void => {
    if (!this.started) return;
    void this.request({ type: 'reader:get-state' });
    this.scheduleUpdate();
  };

  private readonly scheduleUpdate = (): void => {
    if (!this.started || this.timer !== undefined) return;
    this.timer = this.environment.window.setTimeout(this.update, 100);
  };

  private readonly update = (): void => {
    this.timer = undefined;
    if (!this.started) return;
    const { document } = this.environment;
    const videoId = videoIdFromUrl(this.url);
    if (this.currentVideoId !== videoId) {
      this.currentVideoId = videoId;
      this.localError = '';
    }
    if (!videoId) {
      this.view?.dispose();
      this.view = null;
      this.comments = [];
      return;
    }
    const host = document.querySelector<HTMLElement>(
      'ytd-comments#comments, ytd-comments, #comments',
    );
    if (!host) return;
    if (!this.view?.element.isConnected) {
      this.view?.dispose();
      this.view = new ToolbarView(document, {
        command: (command) => this.command(command),
        openEngine: () => {
          void this.request({ type: 'reader:open-engine' });
        },
        enqueueBatch: () => {
          this.comments = extractComments(document, this.url);
          const comments = this.comments.slice(0, 10).map((entry) => entry.comment);
          if (comments.length) this.command({ type: 'enqueue', comments });
        },
        readComment: (element, enqueue) => {
          const comment = extractComments(document, this.url).find(
            (entry) => entry.element === element,
          )?.comment;
          if (comment) this.command({ type: enqueue ? 'enqueue' : 'play', comments: [comment] });
        },
      });
      (host.querySelector('ytd-comments-header-renderer, #header') ?? host).prepend(
        this.view.element,
      );
    }
    this.comments = extractComments(host, this.url);
    this.render();
  };

  private readonly onMutations = (mutations: MutationRecord[]): void => {
    if (videoIdFromUrl(this.url) !== this.currentVideoId) {
      this.scheduleUpdate();
      return;
    }
    // Ignore player frame updates and changes generated by our own controls.
    const relevant = mutations.some((mutation) => {
      const target =
        mutation.target.nodeType === 1
          ? (mutation.target as Element)
          : mutation.target.parentElement;
      if (target?.closest('[data-zcr]')) return false;
      if (target?.closest('ytd-comments, #comments')) return true;
      if (mutation.type !== 'childList') return false;
      return [...mutation.addedNodes, ...mutation.removedNodes].some((node) => {
        if (node.nodeType !== 1) return false;
        const element = node as Element;
        return (
          !element.matches('[data-zcr]') &&
          (element.matches(`ytd-comments, #comments, ${COMMENT_SELECTOR}`) ||
            Boolean(element.querySelector(`ytd-comments, #comments, ${COMMENT_SELECTOR}`)))
        );
      });
    });
    if (relevant) this.scheduleUpdate();
  };
}
