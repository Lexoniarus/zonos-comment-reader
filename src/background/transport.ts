import { type EngineCommandMessage, isReaderReply, type ReaderReply } from '../shared/contracts';

export async function deliverEngineCommand(
  tabs: Pick<typeof chrome.tabs, 'sendMessage'>,
  tabId: number,
  message: EngineCommandMessage | { type: 'engine:get-state' },
): Promise<Extract<ReaderReply, { ok: true }> | null> {
  let reply: unknown;
  try {
    reply = await tabs.sendMessage(tabId, message);
  } catch {
    return null;
  }
  if (!isReaderReply(reply)) return null;
  if (!reply.ok) throw new Error(reply.error);
  return reply;
}
