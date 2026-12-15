import { initialState, isVoiceMode, STATE_STORAGE_KEY, type CommentItem, type ContentRequest, type EngineCommandMessage, type EngineRequest, type ReaderCommand, type ReaderReply, type ReaderState } from '../shared/contracts';

const ENGINE_URL = chrome.runtime.getURL('engine.html');
const PENDING = 'pendingCommands';
const ENGINE_READY = 'engineReadyTab';
const ENGINE_TAB = 'engineTabId';
const ENGINE_INSTANCE = 'engineInstance';
let serial: Promise<unknown> = Promise.resolve();
let stateSerial: Promise<unknown> = Promise.resolve();
let opening: Promise<chrome.tabs.Tab> | null = null;

function videoId(url?: string): string | null {
  if (!url) return null;
  try { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'www.youtube.com' && u.pathname === '/watch' ? u.searchParams.get('v') : null; }
  catch { return null; }
}
function isEngine(sender: chrome.runtime.MessageSender): boolean { return sender.id === chrome.runtime.id && sender.url === ENGINE_URL; }
async function state(): Promise<ReaderState> { return ((await chrome.storage.session.get(STATE_STORAGE_KEY))[STATE_STORAGE_KEY] as ReaderState | undefined) ?? initialState(); }
async function publish(value: ReaderState): Promise<void> {
  await chrome.storage.session.set({ [STATE_STORAGE_KEY]: value });
  const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
  await Promise.all(tabs.filter(t => t.id != null).map(t => chrome.tabs.sendMessage(t.id!, { type: 'reader:state', state: value }).catch(() => {})));
}
async function engineTab(): Promise<chrome.tabs.Tab | null> {
  const saved = await chrome.storage.session.get(ENGINE_TAB);
  return typeof saved[ENGINE_TAB] === 'number' ? chrome.tabs.get(saved[ENGINE_TAB]).catch(() => null) : null;
}
async function ensureEngine(focus: boolean): Promise<chrome.tabs.Tab> {
  const existing = await engineTab();
  if (existing?.id != null) {
    if (focus) await chrome.tabs.update(existing.id, { active: true });
    return existing;
  }
  opening ??= chrome.tabs.create({ url: ENGINE_URL, active: true }).then(async tab => {
    await chrome.storage.session.set({ [ENGINE_TAB]: tab.id }); return tab;
  }).finally(() => { opening = null; });
  const tab = await opening;
  if (tab.id != null) await chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => {});
  return tab;
}
function validateCommand(value: unknown, currentVideo: string): ReaderCommand {
  if (!value || typeof value !== 'object') throw new Error('Ungültiger Vorleseauftrag.');
  const c = value as Record<string, unknown>;
  if (['pause', 'resume', 'next', 'stop'].includes(String(c.type))) return { type: c.type } as ReaderCommand;
  if (c.type === 'set-voice' && isVoiceMode(c.mode)) return { type: 'set-voice', mode: c.mode };
  if ((c.type === 'play' || c.type === 'enqueue') && Array.isArray(c.comments) && c.comments.length <= 100) {
    const comments: CommentItem[] = c.comments.map(v => {
      if (!v || typeof v !== 'object') throw new Error('Ungültiger Kommentar.');
      const item = v as Record<string, unknown>;
      if (item.videoId !== currentVideo || !['id', 'authorKey', 'author', 'text'].every(k => typeof item[k] === 'string') || !item.id || !item.authorKey || (item.text as string).length > 100_000) throw new Error('Ungültiger Kommentar.');
      return { id: String(item.id), videoId: currentVideo, authorKey: String(item.authorKey), author: String(item.author), text: String(item.text) };
    });
    return { type: c.type, comments };
  }
  throw new Error('Unbekannter Vorleseauftrag.');
}
async function dispatch(message: EngineCommandMessage): Promise<void> {
  const tab = await engineTab();
  const ready = (await chrome.storage.session.get(ENGINE_READY))[ENGINE_READY];
  if (tab?.id != null && ready === tab.id) {
    try { await chrome.tabs.sendMessage(tab.id, message); return; } catch { await chrome.storage.session.remove(ENGINE_READY); }
  }
  const queued = (await chrome.storage.session.get(PENDING))[PENDING] as EngineCommandMessage[] | undefined;
  await chrome.storage.session.set({ [PENDING]: [...(queued ?? []), message].slice(-100) });
  await ensureEngine(false);
}

async function handle(raw: ContentRequest | EngineRequest, sender: chrome.runtime.MessageSender): Promise<ReaderReply> {
  if (sender.id !== chrome.runtime.id || !raw || typeof raw !== 'object') return { ok: false };
  if (isEngine(sender)) {
    if (raw.type === 'engine:state') {
      stateSerial = stateSerial.then(async () => {
        const saved = await chrome.storage.session.get([ENGINE_INSTANCE, ENGINE_TAB]);
        if (saved[ENGINE_INSTANCE] !== raw.instanceId || saved[ENGINE_TAB] !== sender.tab?.id) return;
        const latest = await state();
        if (raw.state.revision >= latest.revision) await publish(raw.state);
      }); await stateSerial; return { ok: true };
    }
    if (raw.type === 'engine:ready' && sender.tab?.id != null) {
      const currentEngine = await engineTab();
      if (currentEngine?.id != null && currentEngine.id !== sender.tab.id) return { ok: false, error: 'Ein Stimmen-Tab ist bereits geöffnet. Bitte den vorhandenen Tab verwenden.' };
      await chrome.storage.session.set({ [ENGINE_READY]: sender.tab.id, [ENGINE_TAB]: sender.tab.id, [ENGINE_INSTANCE]: raw.instanceId });
      stateSerial = stateSerial.then(() => publish(initialState())); await stateSerial;
      const queued = ((await chrome.storage.session.get(PENDING))[PENDING] ?? []) as EngineCommandMessage[];
      await chrome.storage.session.remove(PENDING);
      for (const command of queued) {
        const source = await chrome.tabs.get(command.sourceTabId).catch(() => null);
        if (videoId(source?.url) === command.videoId) await chrome.tabs.sendMessage(sender.tab.id, command);
      }
      return { ok: true };
    }
    return { ok: false };
  }
  const sourceTabId = sender.tab?.id;
  const vid = videoId(sender.url);
  if (sourceTabId == null || !sender.url?.startsWith('https://www.youtube.com/')) return { ok: false };
  if (raw.type === 'reader:get-state') return { ok: true, state: await state(), tabId: sourceTabId };
  if (raw.type === 'reader:open-engine') { await ensureEngine(true); return { ok: true }; }
  if (raw.type === 'reader:navigated') {
    const current = await state();
    if (current.sourceTabId === sourceTabId && raw.videoId !== current.videoId && current.videoId) {
      await dispatch({ type: 'engine:command', command: { type: 'stop' }, sourceTabId, videoId: current.videoId });
    }
    // Drop commands still awaiting engine startup for the previous video.
    const pending = ((await chrome.storage.session.get(PENDING))[PENDING] ?? []) as EngineCommandMessage[];
    await chrome.storage.session.set({ [PENDING]: pending.filter(p => p.sourceTabId !== sourceTabId || p.videoId === raw.videoId) });
    return { ok: true };
  }
  if (raw.type === 'reader:command' && vid) {
    const command = validateCommand(raw.command, vid);
    if (command.type === 'set-voice') await chrome.storage.local.set({ voiceMode: command.mode });
    await dispatch({ type: 'engine:command', command, sourceTabId, videoId: vid });
    return { ok: true, tabId: sourceTabId };
  }
  return { ok: false, error: 'Bitte eine normale YouTube-Videoseite öffnen.' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Engine commands and broadcasts are point-to-point; don't answer our own messages.
  if (!message || !['reader:command','reader:get-state','reader:open-engine','reader:navigated','engine:ready','engine:state'].includes(message.type)) return;
  // Commands can wait for an engine response which itself publishes state. Do
  // not serialize engine notifications behind that command (would deadlock).
  const run = () => handle(message, sender).catch(error => ({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  if (isEngine(sender) && message.type === 'engine:state') void run().then(sendResponse);
  else { serial = serial.then(run); void serial.then(sendResponse); }
  return true;
});

chrome.action.onClicked.addListener(() => { void ensureEngine(true); });
chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install') void ensureEngine(true);
});
chrome.tabs.onRemoved.addListener(tabId => {
  void (async () => {
    const saved = await chrome.storage.session.get(ENGINE_TAB);
    if (saved[ENGINE_TAB] === tabId) {
      await chrome.storage.session.remove([ENGINE_READY, ENGINE_TAB, ENGINE_INSTANCE, PENDING]);
      const reset = initialState(); reset.message = 'Stimmen-Tab geschlossen. Zum Neustart auf „Vorlesen“ klicken.';
      await publish(reset);
    } else {
      const current = await state();
      if (current.sourceTabId === tabId && current.videoId) await dispatch({ type: 'engine:command', command: { type: 'stop' }, sourceTabId: tabId, videoId: current.videoId });
    }
  })();
});
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== 'loading' && change.status !== 'complete' && !change.url) return;
  serial = serial.then(async () => {
    const current = await state();
    if (current.sourceTabId === tabId && current.videoId &&
        (change.status === 'loading' || (change.url && videoId(change.url) !== current.videoId))) {
      await dispatch({ type: 'engine:command', command: { type: 'stop' }, sourceTabId: tabId, videoId: current.videoId });
    }
    const saved = await chrome.storage.session.get(ENGINE_TAB);
    if (saved[ENGINE_TAB] === tabId && change.status === 'loading') await chrome.storage.session.remove([ENGINE_READY, ENGINE_INSTANCE]);
    if (saved[ENGINE_TAB] === tabId && change.status === 'complete') {
      // We intentionally avoid the broad "tabs" permission. A page outside
      // our hosts may hide its URL, so the extension-page handshake is truth.
      setTimeout(() => {
        serial = serial.then(async () => {
          const latest = await chrome.storage.session.get([ENGINE_TAB, ENGINE_READY]);
          if (latest[ENGINE_TAB] !== tabId || latest[ENGINE_READY] === tabId) return;
          await chrome.storage.session.remove([ENGINE_TAB, ENGINE_READY, ENGINE_INSTANCE, PENDING]);
          const reset = initialState(); reset.message = 'Stimmen-Tab verlassen. Zum Neustart auf „Vorlesen“ klicken.';
          await publish(reset);
        }).catch(console.error);
      }, 1000);
    }
  }).catch(console.error);
});
