import type { ReaderController } from '../reader/controller';
import {
  type EngineCommandMessage,
  isReaderReply,
  isVoiceMode,
  type ReaderState,
} from '../shared/contracts';
import { EnginePageView } from './page-view';

type PageController = Pick<ReaderController, 'snapshot' | 'activate' | 'command' | 'dispose'>;
interface EngineEnvironment {
  document: Document;
  window: Window;
  runtime: Pick<
    typeof chrome.runtime,
    'sendMessage' | 'onMessage' | 'id' | 'getURL' | 'getManifest'
  >;
  tabs: Pick<typeof chrome.tabs, 'update' | 'create' | 'query'>;
  storage: Pick<chrome.storage.StorageArea, 'get'>;
  supported: boolean;
  instanceId: string;
  createController(emit: (state: ReaderState) => void): PageController;
}

export class EngineApplication {
  private controller: PageController | null = null;
  private view: EnginePageView | null = null;
  private activating = false;
  private connected = false;
  private error = '';
  private errorSource: 'startup' | 'publish' | 'operation' | null = null;
  private generation = 0;
  private lastSourceTabId: number | null = null;

  constructor(private readonly environment: EngineEnvironment) {}

  async start(): Promise<void> {
    if (this.controller) return;
    const generation = this.generation;
    this.error = '';
    this.errorSource = null;
    this.controller = this.environment.createController((state) => {
      if (generation !== this.generation) return;
      this.render(state);
      // Do not await the state acknowledgement: the background command lane
      // may still be waiting for this controller's command to finish.
      if (this.connected) void this.publishState(state, generation);
    });
    this.view = new EnginePageView(
      this.environment.document,
      this.environment.runtime.getManifest().version,
      {
        activate: () => {
          void this.activate();
        },
        returnToYoutube: () => {
          void this.returnToYoutube();
        },
        transport: (action) => {
          void this.transport(action);
        },
      },
    );
    this.environment.runtime.onMessage.addListener(this.onMessage);
    this.environment.window.addEventListener('pagehide', this.onPageHide);
    this.render();
    try {
      const preferences = await this.environment.storage.get('voiceMode');
      if (generation !== this.generation || !this.controller) return;
      if (isVoiceMode(preferences.voiceMode)) {
        await this.controller.command({
          type: 'set-voice',
          mode: preferences.voiceMode,
        });
      }
      if (generation !== this.generation || !this.controller) return;
      await this.connect(generation);
    } catch (error) {
      this.showError(error, generation, 'startup');
    }
  }

  private async connect(generation: number): Promise<void> {
    const ready: unknown = await this.environment.runtime.sendMessage({
      type: 'engine:ready',
      instanceId: this.environment.instanceId,
      state: this.controller?.snapshot(),
    });
    if (generation !== this.generation || !this.controller) return;
    if (!isReaderReply(ready)) throw new Error('Stimmen-Tab konnte nicht verbunden werden.');
    if (!ready.ok) throw new Error(ready.error);
    this.connected = true;
    this.error = '';
    this.errorSource = null;
    this.render();
    void this.publishState(this.controller.snapshot(), generation);
  }

  async dispose(): Promise<void> {
    if (!this.controller) return;
    this.generation++;
    this.environment.runtime.onMessage.removeListener(this.onMessage);
    this.environment.window.removeEventListener('pagehide', this.onPageHide);
    this.view?.dispose();
    this.view = null;
    const controller = this.controller;
    this.controller = null;
    this.connected = false;
    this.activating = false;
    await controller.dispose();
  }

  private render(state = this.controller?.snapshot()): void {
    if (state)
      this.view?.render(state, {
        connected: this.connected,
        supported: this.environment.supported,
        activating: this.activating,
        error: this.error,
        hasSource: this.lastSourceTabId !== null,
      });
  }

  private showError(
    error: unknown,
    generation: number,
    source: 'startup' | 'publish' | 'operation' = 'operation',
  ): void {
    if (generation !== this.generation || !this.controller) return;
    this.error = error instanceof Error ? error.message : String(error);
    this.errorSource = source;
    if (source === 'startup') this.connected = false;
    this.render();
  }

  private async publishState(state: ReaderState, generation: number): Promise<void> {
    try {
      const reply: unknown = await this.environment.runtime.sendMessage({
        type: 'engine:state',
        instanceId: this.environment.instanceId,
        state,
      });
      if (!isReaderReply(reply)) throw new Error('Stimmen-Tab konnte nicht verbunden werden.');
      if (!reply.ok) throw new Error(reply.error);
      if (generation === this.generation && this.controller && this.errorSource === 'publish') {
        this.error = '';
        this.errorSource = null;
        this.render();
      }
    } catch (error) {
      this.showError(error, generation, 'publish');
    }
  }

  private async activate(): Promise<void> {
    if (!this.controller || this.activating || !this.environment.supported) return;
    const generation = this.generation;
    this.activating = true;
    this.error = '';
    this.errorSource = null;
    this.render();
    try {
      if (!this.connected) {
        await this.connect(generation);
        return;
      }
      await this.controller.activate();
    } catch (error) {
      this.showError(error, generation);
    } finally {
      if (generation === this.generation) {
        this.activating = false;
        this.render();
      }
    }
  }

  private async returnToYoutube(): Promise<void> {
    const generation = this.generation;
    const sourceTabId = this.lastSourceTabId;
    try {
      if (sourceTabId != null) {
        await this.environment.tabs.update(sourceTabId, { active: true });
        return;
      }
    } catch {
      /* The source tab may have closed while setup was running. */
    }
    try {
      const tabs = await this.environment.tabs.query({ url: 'https://www.youtube.com/*' });
      const existing = tabs.find((tab) => tab.active) ?? tabs[0];
      if (existing?.id != null) {
        await this.environment.tabs.update(existing.id, { active: true });
        return;
      }
      await this.environment.tabs.create({ url: 'https://www.youtube.com/' });
    } catch (error) {
      this.showError(error, generation);
    }
  }

  private async transport(action: 'pause' | 'next' | 'stop'): Promise<void> {
    const generation = this.generation;
    const state = this.controller?.snapshot();
    if (!state) return;
    try {
      await this.controller?.command({
        type: action === 'pause' && state.status === 'paused' ? 'resume' : action,
      });
    } catch (error) {
      this.showError(error, generation);
    }
  }

  private readonly onPageHide = (): void => {
    void this.dispose();
  };

  private readonly onMessage = (
    raw: unknown,
    sender: chrome.runtime.MessageSender,
    reply: (value: unknown) => void,
  ): boolean | undefined => {
    if (
      sender.id !== this.environment.runtime.id ||
      sender.url !== this.environment.runtime.getURL('background.js') ||
      !raw ||
      typeof raw !== 'object' ||
      !('type' in raw) ||
      (raw.type !== 'engine:command' && raw.type !== 'engine:get-state')
    )
      return;
    if (raw.type === 'engine:get-state') {
      reply({
        ok: true,
        instanceId: this.environment.instanceId,
        state: this.controller?.snapshot(),
      });
      return;
    }
    const message = raw as EngineCommandMessage;
    if (
      !message.command ||
      (message.command.type === 'set-voice' && !isVoiceMode(message.command.mode)) ||
      !this.controller
    )
      return;
    this.lastSourceTabId = message.sourceTabId;
    void this.controller.command(message.command).then(
      () =>
        reply({
          ok: true,
          instanceId: this.environment.instanceId,
          state: this.controller?.snapshot(),
        }),
      (error) => reply({ ok: false, error: String(error) }),
    );
    return true;
  };
}
