## Setup

1. Paste all files into the folder tree.
2. Confirm `engines/stockfish/stockfish-19-lite-single.js` and `.wasm` exist.
3. `chrome://extensions` → Developer Mode → Load unpacked → select this folder.
4. Visit a chess.com or lichess game.

**If the widget appears unstyled** (plain white HTML), open `manifest.json`
and add `"content/widget.css"` to `web_accessible_resources[0].resources`:

    "resources": ["engines/*", "engines/**/*", "content/widget.css"]

## Personalities

- **Best** — top engine move(s)
- **Human** — reduced-strength Stockfish (Maia if loaded)
- **Aggressive** — favours captures, pawn storms, brilliant sacrifices
- **Positional** — top-5 balanced moves
- **Endgame** — deeper search, top-3 moves
- **💎 Brilliant Focus** — only sound sacrifices; falls back to a grey
  "best" arrow when none exist

## Lichess

Lichess sucks and it doesn't work.


