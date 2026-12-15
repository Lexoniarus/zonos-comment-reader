import { ContentApplication } from './application';

new ContentApplication({ document, window, runtime: chrome.runtime, MutationObserver }).start();
