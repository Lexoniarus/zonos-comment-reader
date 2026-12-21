import {
  type ContentRequest,
  type EngineCommandMessage,
  type EngineRequest,
  initialState,
  isReaderState,
  type ReaderReply,
  type ReaderState,
  STATE_STORAGE_KEY,
} from '../shared/contracts';
import { SerialExecutor } from '../shared/serial-executor';
import { isBackgroundMessage, parseReaderCommand } from './messages';
import { deliverEngineCommand } from './transport';

const PENDING = 'pendingCommands';
const ENGINE_TAB = 'engineTabId';
const ENGINE_INSTANCE = 'engineInstance';

export class BackgroundApplication {
  private readonly serial = new SerialExecutor();
  private readonly engineUrl: string;
  private started = false;

  constructor(private readonly api: typeof chrome) {
    this.engineUrl = api.runtime.getURL('engine.html');
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.api.runtime.onMessage.addListener(this.onMessage);
    this.api.runtime.onInstalled.addListener(this.onInstalled);
    this.api.action.onClicked.addListener(this.onAction);
    this.api.tabs.onRemoved.addListener(this.onTabRemoved);
    this.api.tabs.onUpdated.addListener(this.onTabUpdated);
  }

  dispose(): void {
    this.started = false;
    this.api.runtime.onMessage.removeListener(this.onMessage);
    this.api.runtime.onInstalled.removeListener(this.onInstalled);
    this.api.action.onClicked.removeListener(this.onAction);
    this.api.tabs.onRemoved.removeListener(this.onTabRemoved);
    this.api.tabs.onUpdated.removeListener(this.onTabUpdated);
  }

  whenIdle(): Promise<void> {
    return this.serial.whenIdle();
  }

  handleMessage(raw: unknown, sender: chrome.runtime.MessageSender): Promise<ReaderReply> {
    return this.serial
      .run(() => this.routeMessage(raw, sender))
      .catch((error) => ({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }));
  }

  private readonly onMessage = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    respond: (reply: ReaderReply) => void,
  ): true | undefined => {
    if (!isBackgroundMessage(message)) return;
    void this.handleMessage(message, sender).then(respond);
    return true;
  };

  private enqueueEvent(operation: () => Promise<void>): void {
    void this.serial
      .run(async () => {
        if (this.started) await operation();
      })
      .catch(console.error);
  }

  private readonly onAction = (): void => {
    this.enqueueEvent(async () => {
      await this.ensureEngineTab(true);
      await this.installContentScripts();
    });
  };

  private readonly onInstalled = (details: chrome.runtime.InstalledDetails): void => {
    if (details.reason === 'install') this.onAction();
    else if (details.reason === 'update') this.enqueueEvent(() => this.installContentScripts());
  };

  private readonly onTabRemoved = (tabId: number): void => {
    this.enqueueEvent(async () => {
      const saved = await this.api.storage.session.get(ENGINE_TAB);
      if (saved[ENGINE_TAB] === tabId)
        await this.clearEngineSession(
          'Stimmen-Tab geschlossen. Zum Neustart auf „Vorlesen“ klicken.',
        );
    });
  };

  private readonly onTabUpdated = (tabId: number, change: chrome.tabs.OnUpdatedInfo): void => {
    if (change.status !== 'complete') return;
    this.enqueueEvent(async () => {
      const saved = await this.api.storage.session.get(ENGINE_TAB);
      if (saved[ENGINE_TAB] !== tabId) return;
      if (!(await this.getEngineTab()))
        await this.clearEngineSession(
          'Stimmen-Tab verlassen. Zum Neustart auf „Vorlesen“ klicken.',
        );
      else await this.refreshEngine();
    });
  };

  private async installContentScripts(): Promise<void> {
    const tabs = await this.api.tabs.query({ url: 'https://www.youtube.com/*' });
    await Promise.all(
      tabs.map((tab) =>
        tab.id == null
          ? undefined
          : this.api.scripting
              .executeScript({
                target: { tabId: tab.id },
                files: ['content.js'],
              })
              .catch(() => undefined),
      ),
    ); // A tab may close or navigate between query and injection.
  }

  private async getReaderState(): Promise<ReaderState> {
    const saved = (await this.api.storage.session.get(STATE_STORAGE_KEY))[STATE_STORAGE_KEY];
    return isReaderState(saved) ? saved : initialState();
  }

  private async publishState(state: ReaderState): Promise<void> {
    await this.api.storage.session.set({ [STATE_STORAGE_KEY]: state });
    const tabs = await this.api.tabs.query({ url: 'https://www.youtube.com/*' });
    await Promise.all(
      tabs.map((tab) =>
        tab.id == null
          ? undefined
          : this.api.tabs
              .sendMessage(tab.id, { type: 'reader:state', state })
              .catch(() => undefined),
      ),
    );
  }

  private async clearEngineSession(message: string): Promise<void> {
    await this.api.storage.session.remove([ENGINE_TAB, ENGINE_INSTANCE, 'engineReadyTab']);
    await this.publishState({ ...initialState(), message });
    if ((await this.getPendingCommands()).length) {
      const tab = await this.ensureEngineTab(false);
      if (tab.id != null) await this.flushPending(tab.id);
    }
  }

  private async getEngineTab(): Promise<chrome.tabs.Tab | null> {
    const saved = await this.api.storage.session.get(ENGINE_TAB);
    if (typeof saved[ENGINE_TAB] !== 'number') return null;
    const tab = await this.api.tabs.get(saved[ENGINE_TAB]).catch(() => null);
    if (!tab) return null;
    if (tab.url) return tab.url === this.engineUrl ? tab : null;
    if (tab.status === 'loading') return tab;
    // Chrome can hide even our own page URL without the broad tabs permission.
    // Ask the page itself instead of treating a missing URL as a missing engine.
    const reply = await deliverEngineCommand(this.api.tabs, saved[ENGINE_TAB], {
      type: 'engine:get-state',
    });
    return reply?.instanceId && reply.state ? tab : null;
  }

  private async ensureEngineTab(focus: boolean): Promise<chrome.tabs.Tab> {
    const existing = await this.getEngineTab();
    if (existing?.id != null) {
      if (focus) await this.api.tabs.update(existing.id, { active: true });
      return existing;
    }
    const tab = await this.api.tabs.create({ url: this.engineUrl, active: true });
    if (tab.id == null) throw new Error('Der Stimmen-Tab konnte nicht geöffnet werden.');
    await this.api.storage.session.set({ [ENGINE_TAB]: tab.id });
    await this.api.tabs.update(tab.id, { autoDiscardable: false }).catch(() => undefined);
    return tab;
  }

  private async getPendingCommands(): Promise<EngineCommandMessage[]> {
    return (
      ((await this.api.storage.session.get(PENDING))[PENDING] as
        | EngineCommandMessage[]
        | undefined) ?? []
    );
  }

  private async acceptSnapshot(
    tabId: number,
    reply: Extract<ReaderReply, { ok: true }>,
  ): Promise<void> {
    if (!reply.state || !reply.instanceId) return;
    const saved = await this.api.storage.session.get(ENGINE_INSTANCE);
    const changed = saved[ENGINE_INSTANCE] !== reply.instanceId;
    await this.api.storage.session.set({
      [ENGINE_TAB]: tabId,
      [ENGINE_INSTANCE]: reply.instanceId,
    });
    if (changed || reply.state.revision >= (await this.getReaderState()).revision)
      await this.publishState(reply.state);
  }

  private async flushPending(tabId: number): Promise<void> {
    const queued = await this.getPendingCommands();
    for (let index = 0; index < queued.length; index++) {
      let reply: Extract<ReaderReply, { ok: true }> | null;
      try {
        reply = await deliverEngineCommand(this.api.tabs, tabId, queued[index]);
      } catch (error) {
        // A rejected command is consumed; a missing receiver leaves it queued.
        await this.api.storage.session.set({ [PENDING]: queued.slice(index + 1) });
        throw error;
      }
      if (!reply) return;
      await this.api.storage.session.set({ [PENDING]: queued.slice(index + 1) });
      await this.acceptSnapshot(tabId, reply);
    }
  }

  private async dispatchCommand(message: EngineCommandMessage): Promise<void> {
    await this.api.storage.session.set({
      [PENDING]: [...(await this.getPendingCommands()), message].slice(-100),
    });
    const tab = await this.ensureEngineTab(false);
    if (tab.id != null) await this.flushPending(tab.id);
  }

  private async refreshEngine(): Promise<void> {
    const tab = await this.getEngineTab();
    if (tab?.id == null) return;
    const reply = await deliverEngineCommand(this.api.tabs, tab.id, { type: 'engine:get-state' });
    if (!reply) return;
    await this.acceptSnapshot(tab.id, reply);
    await this.flushPending(tab.id);
  }

  private async handleEngineMessage(
    raw: EngineRequest,
    sender: chrome.runtime.MessageSender,
  ): Promise<ReaderReply> {
    if (typeof raw.instanceId !== 'string' || !raw.instanceId || !isReaderState(raw.state))
      return { ok: false, error: 'Ungültiger Vorlesestatus.' };
    const tabId = sender.tab?.id;
    if (tabId == null) return { ok: false, error: 'Ungültiger Stimmen-Tab.' };
    if (raw.type === 'engine:state') {
      const saved = await this.api.storage.session.get([ENGINE_INSTANCE, ENGINE_TAB]);
      if (
        saved[ENGINE_INSTANCE] === raw.instanceId &&
        saved[ENGINE_TAB] === tabId &&
        raw.state.revision >= (await this.getReaderState()).revision
      )
        await this.publishState(raw.state);
      return { ok: true };
    }
    if (raw.type === 'engine:ready') {
      const existing = await this.getEngineTab();
      if (existing?.id != null && existing.id !== tabId)
        return {
          ok: false,
          error: 'Ein Stimmen-Tab ist bereits geöffnet. Bitte den vorhandenen Tab verwenden.',
        };
      await this.acceptSnapshot(tabId, { ok: true, instanceId: raw.instanceId, state: raw.state });
      await this.flushPending(tabId);
      await this.installContentScripts();
      return { ok: true };
    }
    return { ok: false, error: 'Unbekannte Nachricht des Stimmen-Tabs.' };
  }

  private async routeMessage(
    raw: unknown,
    sender: chrome.runtime.MessageSender,
  ): Promise<ReaderReply> {
    if (sender.id !== this.api.runtime.id || !isBackgroundMessage(raw))
      return { ok: false, error: 'Unzulässige Nachricht.' };
    if (sender.url === this.engineUrl)
      return this.handleEngineMessage(raw as EngineRequest, sender);
    const request = raw as ContentRequest;
    const sourceTabId = sender.tab?.id;
    if (sourceTabId == null || !sender.url?.startsWith('https://www.youtube.com/'))
      return { ok: false, error: 'Bitte eine YouTube-Seite öffnen.' };
    if (request.type === 'reader:get-state') {
      await this.refreshEngine();
      return { ok: true, state: await this.getReaderState() };
    }
    if (request.type === 'reader:open-engine') {
      await this.ensureEngineTab(true);
      await this.refreshEngine();
      return { ok: true };
    }
    if (request.type === 'reader:command') {
      // The captured video ID is metadata, not a binding to the tab's current URL.
      const command = parseReaderCommand(request.command);
      if (command.type === 'set-voice')
        await this.api.storage.local.set({ voiceMode: command.mode });
      await this.dispatchCommand({ type: 'engine:command', command, sourceTabId });
      return { ok: true, state: await this.getReaderState() };
    }
    return { ok: false, error: 'Unbekannte Vorleseanfrage.' };
  }
}
