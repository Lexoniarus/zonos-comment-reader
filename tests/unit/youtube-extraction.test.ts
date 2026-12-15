// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { commentText, extractComments, videoIdFromUrl } from '../../src/content/youtube';

const url = 'https://www.youtube.com/watch?v=video123';

function renderer(
  text: string,
  author = '@Alice',
  id = 'comment1',
  tag = 'ytd-comment-view-model',
): HTMLElement {
  const node = document.createElement(tag);
  const who = document.createElement('a');
  who.id = 'author-text';
  who.href = `/@${author.replace('@', '')}`;
  who.textContent = author;
  const time = document.createElement('span');
  time.id = 'published-time-text';
  const link = document.createElement('a');
  link.href = `/watch?v=video123&lc=${id}`;
  link.textContent = 'vor 1 Tag';
  time.append(link);
  const body = document.createElement('div');
  body.id = 'content-text';
  body.textContent = text;
  const ui = document.createElement('button');
  ui.textContent = 'Antworten';
  node.append(who, time, body, ui);
  return node;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('YouTube comment extraction', () => {
  it('limits extraction to normal HTTPS YouTube watch pages', () => {
    expect(videoIdFromUrl(url)).toBe('video123');
    for (const value of [
      'https://www.youtube.com/shorts/video123',
      'https://evil.example/watch?v=a',
      'https://www.youtube.com/',
      'not a URL',
    ])
      expect(videoIdFromUrl(value)).toBeNull();
  });

  it('reads current and legacy renderers in displayed DOM order, without author/UI text', () => {
    document.body.append(
      renderer('Erster Text', '@Alice', 'one'),
      renderer('Antworttext', '@Bob', 'two', 'ytd-comment-renderer'),
    );
    const result = extractComments(document, url).map((entry) => entry.comment);
    expect(result).toEqual([
      {
        id: 'one',
        videoId: 'video123',
        authorKey: '/@alice',
        author: '@Alice',
        text: 'Erster Text',
      },
      { id: 'two', videoId: 'video123', authorKey: '/@bob', author: '@Bob', text: 'Antworttext' },
    ]);
  });

  it('skips collapsed replies and hidden text but includes expanded replies', () => {
    const hidden = document.createElement('div');
    hidden.hidden = true;
    hidden.append(renderer('Verborgene Antwort', '@Bob', 'hidden'));
    const collapsed = document.createElement('div');
    collapsed.style.display = 'none';
    collapsed.append(renderer('Noch verborgen', '@Bob', 'collapsed'));
    const visible = renderer('Sichtbarer Text', '@Alice', 'visible');
    const fragment = document.createElement('span');
    fragment.setAttribute('aria-hidden', 'true');
    fragment.textContent = ' darf nicht vorgelesen werden';
    visible.querySelector('#content-text')!.append(fragment);
    document.body.append(hidden, collapsed, visible);
    expect(extractComments(document, url).map((entry) => entry.comment.text)).toEqual([
      'Sichtbarer Text',
    ]);
    hidden.hidden = false;
    expect(extractComments(document, url).map((entry) => entry.comment.id)).toEqual([
      'hidden',
      'visible',
    ]);
  });

  it('does not duplicate modern renderers nested in a legacy wrapper or repeated permalinks', () => {
    const wrapper = document.createElement('ytd-comment-renderer');
    wrapper.append(renderer('Einmal lesen', '@Alice', 'same'));
    document.body.append(wrapper, renderer('Einmal lesen', '@Alice', 'same'));
    expect(extractComments(document, url)).toHaveLength(1);
  });

  it('keeps fallback IDs and author keys stable when read buttons are inserted', () => {
    const node = renderer('Text ohne Permalink');
    node.querySelector('#published-time-text')!.remove();
    document.body.append(node);
    const before = extractComments(document, url)[0]!.comment;
    const controls = document.createElement('div');
    controls.dataset.zcr = 'comment-actions';
    controls.textContent = 'Vorlesen +';
    node.append(controls);
    expect(extractComments(document, url)[0]!.comment).toEqual(before);
  });

  it('preserves emoji alternatives and treats user text as text', () => {
    const body = document.createElement('div');
    body.append(document.createTextNode('<script>untrusted</script>'));
    body.append(document.createElement('br'));
    const emoji = document.createElement('img');
    emoji.alt = '🙂';
    body.append(emoji);
    document.body.append(body);
    expect(commentText(body)).toBe('<script>untrusted</script> 🙂');
  });
});
