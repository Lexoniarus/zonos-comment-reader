import { type EngineCommandMessage, isReaderReply } from '../shared/contracts';

export async function deliverEngineCommand(
  tabs: Pick<typeof chrome.tabs, 'sendMessage'>,
  tabId: number,
  message: EngineCommandMessage,
): Promise<boolean> {
  let reply: unknown;
  try {
    reply = await tabs.sendMessage(tabId, message);
  } catch {
    return false;
  }
  if (!isReaderReply(reply)) return false;
  if (!reply.ok) throw new Error(reply.error);
  return true;
}
