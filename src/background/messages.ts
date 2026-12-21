import { type CommentItem, isVoiceMode, type ReaderCommand } from '../shared/contracts';

const MESSAGE_TYPES = new Set([
  'reader:command',
  'reader:get-state',
  'reader:open-engine',
  'engine:ready',
  'engine:state',
]);

export function isBackgroundMessage(value: unknown): value is { type: string } {
  return (
    !!value &&
    typeof value === 'object' &&
    'type' in value &&
    typeof value.type === 'string' &&
    MESSAGE_TYPES.has(value.type)
  );
}

export function parseReaderCommand(value: unknown): ReaderCommand {
  if (!value || typeof value !== 'object') throw new Error('Ungültiger Vorleseauftrag.');
  const command = value as Record<string, unknown>;
  if (
    command.type === 'pause' ||
    command.type === 'resume' ||
    command.type === 'next' ||
    command.type === 'stop'
  )
    return { type: command.type };
  if (command.type === 'set-voice' && isVoiceMode(command.mode))
    return { type: 'set-voice', mode: command.mode };
  if (
    (command.type === 'play' || command.type === 'enqueue') &&
    Array.isArray(command.comments) &&
    command.comments.length <= 100
  ) {
    const comments: CommentItem[] = command.comments.map((value) => {
      if (!value || typeof value !== 'object') throw new Error('Ungültiger Kommentar.');
      const item = value as Record<string, unknown>;
      if (
        typeof item.videoId !== 'string' ||
        !item.videoId ||
        item.videoId.length > 200 ||
        typeof item.id !== 'string' ||
        !item.id ||
        typeof item.authorKey !== 'string' ||
        !item.authorKey ||
        typeof item.author !== 'string' ||
        typeof item.text !== 'string' ||
        item.text.length > 100_000
      )
        throw new Error('Ungültiger Kommentar.');
      return {
        id: item.id,
        videoId: item.videoId,
        authorKey: item.authorKey,
        author: item.author,
        text: item.text,
      };
    });
    return { type: command.type, comments };
  }
  throw new Error('Unbekannter Vorleseauftrag.');
}
