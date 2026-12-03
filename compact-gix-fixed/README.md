# Compact Gix

Multi-engine chess analysis overlay for chess.com and lichess.org.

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

## Fair-play warning

Auto-move and premove may violate fair-play policy on rated games.
**Use only in analysis boards, unrated/practice games, or study.**
Both toggles are OFF by default.

### Lichess fair-play note

Compact Gix engine suggestions are limited to Lichess Analysis, Study, Editor,
and Import pages. It does not provide engine hints, automatic moves, or premoves
on active Lichess game pages. Use the Analysis board after a game has finished.

In Lichess Human mode, the overlay can show multiple candidate moves while
Auto Move is off. Candidate arrows are graded from their evaluation loss; the
human-style move selection is separate from Auto Move.
