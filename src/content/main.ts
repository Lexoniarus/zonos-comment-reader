import { ContentApplication } from './application';

const scope = globalThis as typeof globalThis & { zonosCommentReader?: ContentApplication };
scope.zonosCommentReader?.dispose();
scope.zonosCommentReader = new ContentApplication({
  document,
  window,
  runtime: chrome.runtime,
  MutationObserver,
});
scope.zonosCommentReader.start();
