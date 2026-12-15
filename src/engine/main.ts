import { ReaderController } from '../reader/controller';
import { EngineApplication } from './application';
import { StreamingAudioOutput } from './audio-output';
import { ZonosEngine } from './zonos-engine';
import './style.css';

void new EngineApplication({
  document,
  window,
  runtime: chrome.runtime,
  tabs: chrome.tabs,
  storage: chrome.storage.local,
  supported: 'gpu' in navigator,
  instanceId: crypto.randomUUID(),
  createController: (emit) =>
    new ReaderController(new ZonosEngine(), new StreamingAudioOutput(), emit),
}).start();
