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
import { isBackgroundMessage, parseReaderCommand, parseVideoId } from './messages';
import { deliverEngineCommand } from './transport';

const PENDING = 'pendingCommands';
const ENGINE_READY = 'engineReadyTab';
const ENGINE_TAB = 'engineTabId';
const ENGINE_INSTANCE = 'engineInstance';

export class BackgroundApplication {
  private readonly serial = new SerialExecutor();
  private readonly engineUrl: string;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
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
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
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
    });
  };

  private readonly onInstalled = (details: chrome.runtime.InstalledDetails): void => {
    if (details.reason === 'install') this.onAction();
  };

  private readonly onTabRemoved = (tabId: number): void => {
    this.enqueueEvent(async () => {
      const saved = await this.api.storage.session.get(ENGINE_TAB);
      if (saved[ENGINE_TAB] === tabId) {
        await this.clearEngineSession(
          'Stimmen-Tab geschlossen. Zum Neustart auf „Vorlesen“ klicken.',
        );
      } else {
        const current = await this.getReaderState();
        if (current.sourceTabId === tabId && current.videoId)
          await this.dispatchCommand({
            type: 'engine:command',
            command: { type: 'stop' },
            sourceTabId: tabId,
            videoId: current.videoId,
          });
      }
    });
  };

  private readonly onTabUpdated = (tabId: number, change: chrome.tabs.OnUpdatedInfo): void => {
    if (change.status !== 'loading' && change.status !== 'complete' && !change.url) return;
    this.enqueueEvent(async () => {
      const current = await this.getReaderState();
      if (
        current.sourceTabId === tabId &&
        current.videoId &&
        (change.status === 'loading' ||
          (change.url && parseVideoId(change.url) !== current.videoId))
      ) {
        await this.dispatchCommand({
          type: 'engine:command',
          command: { type: 'stop' },
          sourceTabId: tabId,
          videoId: current.videoId,
        });
      }
      const saved = await this.api.storage.session.get(ENGINE_TAB);
      if (saved[ENGINE_TAB] !== tabId) return;
      if (change.status === 'loading')
        await this.api.storage.session.remove([ENGINE_READY, ENGINE_INSTANCE]);
      if (change.status === 'complete') this.scheduleEngineCheck(tabId);
    });
  };

  private scheduleEngineCheck(tabId: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.enqueueEvent(async () => {
        const saved = await this.api.storage.session.get([ENGINE_TAB, ENGINE_READY]);
        if (saved[ENGINE_TAB] !== tabId || saved[ENGINE_READY] === tabId) return;
        await this.clearEngineSession(
          'Stimmen-Tab verlassen. Zum Neustart auf „Vorlesen“ klicken.',
        );
      });
    }, 1000);
    this.timers.add(timer);
  }

  private async getReaderState(): Promise<ReaderState> {
    return (
      ((await this.api.storage.session.get(STATE_STORAGE_KEY))[STATE_STORAGE_KEY] as
        | ReaderState
        | undefined) ?? initialState()
    );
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
    await this.api.storage.session.remove([ENGINE_READY, ENGINE_TAB, ENGINE_INSTANCE, PENDING]);
    await this.publishState({ ...initialState(), message });
  }

  private async getEngineTab(): Promise<chrome.tabs.Tab | null> {
    const saved = await this.api.storage.session.get(ENGINE_TAB);
    return typeof saved[ENGINE_TAB] === 'number'
      ? this.api.tabs.get(saved[ENGINE_TAB]).catch(() => null)
      : null;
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

  private async dispatchCommand(message: EngineCommandMessage): Promise<void> {
    const tab = await this.getEngineTab();
    const ready = (await this.api.storage.session.get(ENGINE_READY))[ENGINE_READY];
    if (tab?.id != null && ready === tab.id) {
      if (await deliverEngineCommand(this.api.tabs, tab.id, message)) return;
      await this.api.storage.session.remove(ENGINE_READY);
    }
    await this.api.storage.session.set({
      [PENDING]: [...(await this.getPendingCommands()), message].slice(-100),
    });
    await this.ensureEngineTab(false);
  }

  private async handleEngineMessage(
    raw: EngineRequest,
    sender: chrome.runtime.MessageSender,
  ): Promise<ReaderReply> {
    if (typeof raw.instanceId !== 'string' || !raw.instanceId)
      return { ok: false, error: 'Ungültige Stimmen-Sitzung.' };
    if (raw.type === 'engine:state') {
      if (!isReaderState(raw.state)) return { ok: false, error: 'Ungültiger Vorlesestatus.' };
      const saved = await this.api.storage.session.get([ENGINE_INSTANCE, ENGINE_TAB]);
      if (saved[ENGINE_INSTANCE] !== raw.instanceId || saved[ENGINE_TAB] !== sender.tab?.id)
        return { ok: true };
      const latest = await this.getReaderState();
      if (raw.state.revision >= latest.revision) await this.publishState(raw.state);
      return { ok: true };
    }
    if (raw.type === 'engine:ready' && sender.tab?.id != null) {
      const existing = await this.getEngineTab();
      if (existing?.id != null && existing.id !== sender.tab.id)
        return {
          ok: false,
          error: 'Ein Stimmen-Tab ist bereits geöffnet. Bitte den vorhandenen Tab verwenden.',
        };
      await this.api.storage.session.set({
        [ENGINE_READY]: sender.tab.id,
        [ENGINE_TAB]: sender.tab.id,
        [ENGINE_INSTANCE]: raw.instanceId,
      });
      await this.publishState(initialState());
      const queued = await this.getPendingCommands();
      for (let index = 0; index < queued.length; index++) {
        const command = queued[index];
        const source = await this.api.tabs.get(command.sourceTabId).catch(() => null);
        if (parseVideoId(source?.url) === command.videoId) {
          if (!(await deliverEngineCommand(this.api.tabs, sender.tab.id, command))) {
            await this.api.storage.session.remove(ENGINE_READY);
            throw new Error('Der Stimmen-Tab ist nicht erreichbar. Bitte erneut versuchen.');
          }
        }
        await this.api.storage.session.set({ [PENDING]: queued.slice(index + 1) });
      }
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
    const videoId = parseVideoId(sender.url);
    if (sourceTabId == null || !sender.url?.startsWith('https://www.youtube.com/'))
      return { ok: false, error: 'Bitte eine YouTube-Seite öffnen.' };
    if (request.type === 'reader:get-state')
      return { ok: true, state: await this.getReaderState(), tabId: sourceTabId };
    if (request.type === 'reader:open-engine') {
      await this.ensureEngineTab(true);
      return { ok: true };
    }
    if (request.type === 'reader:navigated') {
      const current = await this.getReaderState();
      if (
        current.sourceTabId === sourceTabId &&
        request.videoId !== current.videoId &&
        current.videoId
      )
        await this.dispatchCommand({
          type: 'engine:command',
          command: { type: 'stop' },
          sourceTabId,
          videoId: current.videoId,
        });
      const pending = await this.getPendingCommands();
      await this.api.storage.session.set({
        [PENDING]: pending.filter(
          (command) => command.sourceTabId !== sourceTabId || command.videoId === request.videoId,
        ),
      });
      return { ok: true };
    }
    if (request.type === 'reader:command' && videoId) {
      const command = parseReaderCommand(request.command, videoId);
      if (command.type === 'set-voice')
        await this.api.storage.local.set({ voiceMode: command.mode });
      await this.dispatchCommand({ type: 'engine:command', command, sourceTabId, videoId });
      return { ok: true, tabId: sourceTabId };
    }
    return { ok: false, error: 'Bitte eine normale YouTube-Videoseite öffnen.' };
  }
}
