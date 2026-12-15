export const CONTENT_STYLES = `
[data-zcr] { font-family: Roboto, Arial, sans-serif; font-size: 13px; box-sizing: border-box; }
[data-zcr="toolbar"] { --zcr-border: #d3d5d9; --zcr-ink: #24262b; --zcr-surface: #f7f8fa; color: var(--zcr-ink); background: var(--zcr-surface); border: 1px solid var(--zcr-border); border-radius: 12px; margin: 12px 0 18px; padding: 12px; }
html[dark] [data-zcr="toolbar"] { --zcr-border: #44474d; --zcr-ink: #f2f2f3; --zcr-surface: #222429; }
.zcr-heading { font-weight: 600; font-size: 14px; letter-spacing: .1px; margin: 0 0 8px; }
.zcr-buttons, [data-zcr="comment-actions"] { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
[data-zcr="comment-actions"] { margin: 6px 0; }
[data-zcr] button, [data-zcr] select { font: inherit; color: inherit; background: transparent; border: 1px solid #91959e; border-radius: 18px; padding: 6px 10px; min-height: 30px; cursor: pointer; }
[data-zcr="comment-actions"] button { color: var(--yt-spec-text-primary, #313338); font-size: 12px; padding: 3px 9px; min-height: 26px; border-color: var(--yt-spec-10-percent-layer, #aaa); }
[data-zcr] button:hover:not(:disabled) { background: #80808022; }
[data-zcr] button:focus-visible, [data-zcr] select:focus-visible { outline: 2px solid #3b82f6; outline-offset: 3px; }
[data-zcr] button:disabled { opacity: .48; cursor: default; }
.zcr-voice-label { display: flex; align-items: center; gap: 6px; }
[data-zcr] select { max-width: 180px; }
[data-zcr] option { color: #24262b; background: #fff; }
.zcr-status { margin: 10px 0 0; line-height: 1.45; overflow-wrap: anywhere; }
.zcr-current { margin: 4px 0 0; color: inherit; opacity: .8; line-height: 1.45; overflow-wrap: anywhere; }
.zcr-setup { margin-top: 8px; }
[data-zcr] [hidden] { display: none !important; }
`;
