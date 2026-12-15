import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';

const guide = readFileSync(new URL('../../installer/START-HIER.html', import.meta.url), 'utf8');
const load = (url: string) => new JSDOM(guide, { url, runScripts: 'dangerously' });

describe('local installation guide', () => {
  it('resolves the selected extension folder on Windows, decoding spaces and non-ASCII names', () => {
    const dom = load('file:///C:/Users/L%C3%A9a/My%20Downloads/Zonos/START-HIER.html');
    expect((dom.window.document.getElementById('extension-path') as HTMLInputElement).value).toBe(
      'C:\\Users\\Léa\\My Downloads\\Zonos\\Erweiterung',
    );
    dom.window.close();
  });
  it('preserves POSIX paths and supports a Windows network share', () => {
    const posix = load('file:///home/alex/My%20Tools/Zonos/START-HIER.html');
    expect((posix.window.document.getElementById('extension-path') as HTMLInputElement).value).toBe(
      '/home/alex/My Tools/Zonos/Erweiterung',
    );
    posix.window.close();
    const unc = load('file://fileserver/Tools/Zonos/START-HIER.html');
    expect((unc.window.document.getElementById('extension-path') as HTMLInputElement).value).toBe(
      '\\\\fileserver\\Tools\\Zonos\\Erweiterung',
    );
    unc.window.close();
  });
  it('copies the real folder path through the available clipboard API', async () => {
    const dom = load('file:///C:/Tools/Zonos/START-HIER.html');
    const writeText = vi.fn(async () => {});
    Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText } });
    (
      dom.window.document.querySelector('[data-copy="extension-path"]') as HTMLButtonElement
    ).click();
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('path-feedback')?.textContent).toContain(
        'Ordnerpfad kopiert',
      ),
    );
    expect(writeText).toHaveBeenCalledWith('C:\\Tools\\Zonos\\Erweiterung');
    dom.window.close();
  });
  it('falls back to selecting readable text when local-file clipboard access is denied', async () => {
    const dom = load('file:///home/alex/Zonos/START-HIER.html');
    Object.defineProperty(dom.window.navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new Error('denied');
        },
      },
    });
    (
      dom.window.document.querySelector('[data-copy="chrome-address"]') as HTMLButtonElement
    ).click();
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('address-feedback')?.textContent).toContain(
        'Strg+C',
      ),
    );
    const field = dom.window.document.getElementById('chrome-address') as HTMLInputElement;
    expect(dom.window.document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe('chrome://extensions/'.length);
    expect(dom.window.document.getElementById('address-feedback')?.textContent).toContain('Strg+C');
    dom.window.close();
  });
  it('uses the browser copy fallback before asking for a manual shortcut', async () => {
    const dom = load('file:///C:/Tools/Zonos/START-HIER.html');
    const execCommand = vi.fn(() => true);
    Object.defineProperty(dom.window.document, 'execCommand', { value: execCommand });
    (
      dom.window.document.querySelector('[data-copy="chrome-address"]') as HTMLButtonElement
    ).click();
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('address-feedback')?.textContent).toContain(
        'Kopiert.',
      ),
    );
    expect(execCommand).toHaveBeenCalledWith('copy');
    dom.window.close();
  });
});
