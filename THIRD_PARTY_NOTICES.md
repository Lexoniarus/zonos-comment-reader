# Third-party notices

The extension uses the ZONOS3-Mini browser runtime from
[Lexoniarus/ZONOS3-Mini](https://github.com/Lexoniarus/ZONOS3-Mini), originally
[Zyphra/ZONOS3-Mini](https://github.com/Zyphra/ZONOS3-Mini), under the MIT license.
The exact commit, changes and bundled module hashes are in
`vendor/zonos/provenance.json`. Its MIT license and upstream notices/licenses
are included beside the runtime. Changes include per-instance lifecycle,
six-voice selection, offline asset caching and streamed error propagation.

The streaming adapter and WebAudio output are adapted from Character Chronicles
(Copyright 2026 Alex, MIT). Its complete license is included as
`vendor/zonos/CHARACTER_CHRONICLES_LICENSE.md`. Character-specific text rewriting,
game code, character art and other private assets are not included.

ZONOS3-Mini model weights are distributed separately by Zyphra under Apache 2.0:
https://huggingface.co/Zyphra/ZONOS3-Mini. The extension downloads data from the
fixed revision in `vendor/zonos/provenance.json`; model weights are not embedded
in this release. The selected speaker embeddings, reference codes and previews
are read from that same published model release. This project does not claim
ownership of the model or the original voice assets.

The runtime contains upstream third-party components; their notices and license
texts are retained in `vendor/zonos/NOTICE` and `vendor/zonos/licenses/`.
Build/test tools are development dependencies recorded in the lockfiles and
are not shipped as separate browser libraries.
