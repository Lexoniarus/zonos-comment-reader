import type { CommentItem } from '../shared/contracts';

export const COMMENT_SELECTOR = 'ytd-comment-view-model, ytd-comment-renderer';

export interface ExtractedComment {
  element: HTMLElement;
  textElement: HTMLElement;
  comment: CommentItem;
}

export function videoIdFromUrl(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || !['youtube.com', 'www.youtube.com'].includes(url.hostname))
      return null;
    if (url.pathname !== '/watch') return null;
    return url.searchParams.get('v')?.trim() || null;
  } catch {
    return null;
  }
}

/** Includes collapsed ancestors: loaded replies are often still present in the DOM. */
export function isVisible(element: Element): boolean {
  for (let current: Element | null = element; current; current = current.parentElement) {
    if (
      current.hasAttribute('hidden') ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true'
    )
      return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (
      style?.display === 'none' ||
      style?.visibility === 'hidden' ||
      style?.visibility === 'collapse'
    )
      return false;
    if (
      current.tagName === 'DETAILS' &&
      !current.hasAttribute('open') &&
      element.closest('summary')?.parentElement !== current
    )
      return false;
  }
  return true;
}

function ownElement(renderer: HTMLElement, selector: string): HTMLElement | null {
  return (
    Array.from(renderer.querySelectorAll<HTMLElement>(selector)).find(
      (element) => element.closest(COMMENT_SELECTOR) === renderer,
    ) ?? null
  );
}

/** Read the comment body only, including emoji alternatives but excluding hidden fragments. */
export function commentText(element: HTMLElement): string {
  const fragments: string[] = [];
  function visit(node: Node): void {
    if (node.nodeType === 3) {
      fragments.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== 1) return;
    const child = node as HTMLElement;
    if (
      ['SCRIPT', 'STYLE', 'BUTTON', 'TEMPLATE'].includes(child.tagName) ||
      child.closest('[data-zcr]') ||
      !isVisible(child)
    )
      return;
    if (child.tagName === 'BR') fragments.push('\n');
    else if (child.tagName === 'IMG') fragments.push(child.getAttribute('alt') ?? '');
    else for (const descendant of child.childNodes) visit(descendant);
  }
  visit(element);
  return fragments
    .join('')
    .replace(/[\s\u00a0]+/gu, ' ')
    .trim();
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function authorIdentity(
  author: HTMLElement | null,
  baseUrl: string,
): { authorKey: string; author: string } {
  const label = author?.textContent?.replace(/\s+/gu, ' ').trim() || 'Unbekannter Autor';
  const href = author?.getAttribute('href');
  if (href) {
    try {
      const url = new URL(href, baseUrl);
      if (
        ['www.youtube.com', 'youtube.com'].includes(url.hostname) &&
        /^\/(?:@|channel\/|user\/|c\/)/u.test(url.pathname)
      ) {
        const path = url.pathname.replace(/\/$/u, '');
        return {
          author: label,
          authorKey: path.startsWith('/@') ? path.toLocaleLowerCase('en-US') : path,
        };
      }
    } catch {
      /* use the displayed handle */
    }
  }
  return { author: label, authorKey: `name:${label.toLocaleLowerCase('en-US')}` };
}

function commentId(
  renderer: HTMLElement,
  baseUrl: string,
  authorKey: string,
  text: string,
): string {
  for (const link of renderer.querySelectorAll<HTMLAnchorElement>(
    '#published-time-text a, a#published-time-text, a[href*="lc="]',
  )) {
    if (link.closest(COMMENT_SELECTOR) !== renderer || link.closest('#content-text')) continue;
    try {
      const url = new URL(link.getAttribute('href') ?? '', baseUrl);
      const id = url.searchParams.get('lc');
      if (['www.youtube.com', 'youtube.com'].includes(url.hostname) && id) return id;
    } catch {
      /* try another permalink */
    }
  }
  const id = renderer.getAttribute('data-comment-id');
  return id?.trim() || `text-${stableHash(`${authorKey}\n${text}`)}`;
}

export function extractComments(root: ParentNode, pageUrl: string): ExtractedComment[] {
  const videoId = videoIdFromUrl(pageUrl);
  if (!videoId) return [];
  const result: ExtractedComment[] = [];
  const ids = new Set<string>();
  for (const element of root.querySelectorAll<HTMLElement>(COMMENT_SELECTOR)) {
    if (!isVisible(element)) continue;
    const textElement = ownElement(element, '#content-text');
    if (!textElement || !isVisible(textElement)) continue;
    const text = commentText(textElement);
    if (!text) continue;
    const authorElement = ownElement(
      element,
      'a#author-text, #author-text, a[href^="/@"], a[href^="/channel/"]',
    );
    const identity = authorIdentity(authorElement, pageUrl);
    const id = commentId(element, pageUrl, identity.authorKey, text);
    if (ids.has(id)) continue;
    ids.add(id);
    result.push({ element, textElement, comment: { id, videoId, ...identity, text } });
  }
  return result;
}
