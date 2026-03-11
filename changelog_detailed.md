# Detailed Changelog

## 2026-03-12

### Enhancement: Poke cooldown reduced to 3s

- **`app/static/js/app.js`**: Changed poke cooldown from 5000ms to 3000ms in both `doPoke()` guard and `renderActionButtons()` disabled check.

### Feature: Meld display toggles in settings

- **`app/static/index.html`**: Added "Hand Display" section in in-game settings panel with two toggle switches: "Show Meld Groups" and "Preserve Hand Order".
- **`app/static/js/app.js`**: Added `showMeldGroups` and `preserveMeldOrder` state variables (default true). `renderPlayerHand()` conditionally applies meld highlighting, gaps, and opacity classes based on `showMeldGroups`. `syncLocalHandOrder()` uses server card order when `preserveMeldOrder` is false. `initGameSettings()` binds toggle change handlers. `renderGameSettings()` syncs toggle checked state.

### Feature: Drag gap animation

- **`app/static/js/app.js`**: `bindDragEvents()` now adds `drag-gap-left` or `drag-gap-right` classes alongside the existing `drag-over-*` classes during dragover, creating a visual gap to show where the card will drop.
- **`app/static/css/style.css`**: Added `.card.drag-gap-left` (margin-left 18px) and `.card.drag-gap-right` (margin-right 18px) with `transition: margin .15s ease`. Added `margin` to the base `.card` transition property for smooth gap animation.

### Fix: Animated card back CSS selectors

- **`app/static/css/style.css`**: Added `.color-swatch[class*="anim-"]::after { display: none; }` to hide the inner border overlay on animated swatches. Added `.color-swatch.anim-starfield::before` to the starfield star pattern selector. Added `.color-swatch.anim-*.selected` rules with higher specificity to ensure gold border shows on selected animated swatches.

---

### Feature: Poke button with Navi sound

- **`app/routes/ws.py`**: Added `poke` message handler that relays a `poked` event to the opponent in the same lobby.
- **`app/static/js/app.js`**: Added `doPoke()` function with 5-second cooldown (`lastPokeTime` tracking). `playPokeSound()` creates ascending sine wave chirp (1200→1600→2400 Hz, 60ms each) via Web Audio API — Navi-like "Hey, listen!" sound. Poke button appears in `renderActionButtons()` when it's the opponent's turn. `poked` message handler plays sound and shows banner notification.

### Fix: Radio skip playing tracks on top of each other

- **`app/static/js/app.js`**: Replaced chiptunePlayer internals — added `_activeOscs` array to track all spawned oscillators. New `_stopAllOscs()` method force-disconnects and stops all scheduled oscillators immediately on skip/stop. Each `_playNote` now pushes oscillator to `_activeOscs` with `onended` cleanup. `skip()` and `stop()` both call `_stopAllOscs()` before starting new playback.

### Feature: Radio auto-continue to next track

- **`app/static/js/app.js`**: Changed `_playLoop` setTimeout callback to advance `currentTrack = (currentTrack + 1) % 3` and call `updateRadioUI()` before looping. Tracks now cycle through all 3 songs continuously instead of repeating the same track.

### Feature: Meld spacing between card groups

- **`app/static/js/app.js`**: In `renderPlayerHand()`, added meld group transition detection: compares `meldGroups[card_id]` of adjacent cards in user's `localHandOrder`. When adjacent cards belong to different meld groups (excluding deadwood-to-deadwood), applies `meld-gap` CSS class for visual separation.
- **`app/static/css/style.css`**: Existing `.meld-gap` class (18px margin-left with decorative vertical divider via `::before` pseudo-element) now actively used.

### Enhancement: Preserve user's manual card arrangement

- No code changes needed — the existing `localHandOrder` mechanism already preserves user's drag-and-drop arrangement. Meld gap detection operates on the user's current card order rather than re-sorting cards. This ensures manually positioned melds stay in place.

---

## 2026-03-11

### Fix: Card hand wrapping at large sizes

- **`app/static/css/style.css`**: `.player-hand` changed to `flex-wrap: nowrap` with `overflow-x: auto` and thin styled scrollbar. Cards get `flex-shrink: 0` to maintain set size. Single-row layout preserved at all card sizes.

### Feature: Club Radio skip & track names

- **`app/static/js/app.js`**: Added `TRACK_NAMES` array ("Lobby Lounge", "Card Shuffle", "High Stakes"). `updateRadioUI()` shows current track name and skip button when playing. `skipTrack()` cycles to next track. `chiptunePlayer.skip()` method stops current loop and starts next track.
- **`app/static/index.html`**: Added skip button (`#radio-skip`) and track name display (`#radio-track-name`) in Club Radio section.
- **`app/static/css/style.css`**: `.radio-track-name` styling (gold, 12px).

### Feature: Animated card backs (CSS-only)

- **`app/static/css/style.css`**: Three animated card back styles via pure CSS:
  - `anim-gradient`: Shifting 4-color diagonal gradient (4s ease infinite)
  - `anim-holo`: Holographic shimmer with 6-color gradient (3s linear infinite)
  - `anim-starfield`: Dark space background with twinkling star dots via `::before` radial-gradients (2s alternate)
  - All animated backs hide the default `::after` crosshatch pattern
  - Swatch previews also animate in settings panels
- **`app/static/js/app.js`**: `CARD_BACK_OPTIONS` restructured with `id` field. Added `isAnimatedBack()`, `cardBackStyle()`, `cardBackClass()` helpers. All card-back rendering (opponent hand, stock pile, settings swatches) uses helpers to handle both static colors and animated CSS classes.

### Feature: Big Gin fireworks celebration

- **`app/static/js/app.js`**: `showFireworks()` creates a temporary full-screen canvas overlay (z-index 300, pointer-events none). Spawns 6 staggered bursts of 50 particles + 20 sparkle trail particles each. Particles have velocity, gravity, color decay, and life fade. Sparkle particles twinkle randomly. Canvas auto-removes after all particles die or 4.5s timeout. Triggered in `state_sync` handler when `round_result.method === "big_gin"`.

### Feature: 4-color suits with larger symbols

- **`app/static/css/style.css`**: Replaced `.card.red`/`.card.black` with per-suit classes: `.card.suit-H` (red #c0392b), `.card.suit-D` (blue #2980b9), `.card.suit-C` (green #27ae60), `.card.suit-S` (black #2c3e50). Same for `.discard-card-display`. Increased `.card-suit` font-size from 24px to 32px, `.card-rank` from 20px to 22px, corner text from 10px to 11px.
- **`app/static/js/app.js`**: Removed `RED_SUITS` set. `renderPlayerHand()` and `renderDiscardPile()` now use `suit-${c.suit}` classes instead of red/black. Discard pile suit symbol increased to 26px.

### Feature: Drawn card glow effect

- **`app/static/js/app.js`**: Added `justDrawnCardId` and `justDrawnTimer` state. `syncLocalHandOrder()` detects when exactly 1 new card appears (a draw, not initial deal) and sets `justDrawnCardId` with 900ms timeout. `renderPlayerHand()` adds `just-drawn` class to the card.
- **`app/static/css/style.css`**: `.card.just-drawn` animation: `cardGlow` keyframes (gold box-shadow pulse, plays twice over 0.4s each).

### Feature: Redacted action log entries

- **`app/static/js/app.js`**: `renderActionLog()` now checks each "discarded" log entry — if the mentioned card_id doesn't match the current discard pile top, it's replaced with "####". Keeps most recent discard visible, hides history.

### Feature: In-game settings panel

- **`app/static/index.html`**: Added gear button (`#game-settings-toggle`) positioned next to help button, and slide-out panel (`#game-settings-panel`) with sections: Board Theme (swatches), Card Size (range slider), Card Back (color swatches), Club Radio (toggle switch).
- **`app/static/css/style.css`**: `.game-settings-toggle` (fixed top-right at 56px), `.game-settings-panel` (slides from right, 380px wide), theme swatches, slider, toggle switch styles.
- **`app/static/js/app.js`**: `initGameSettings()` sets up toggle, slider, and radio checkbox handlers. `renderGameSettings()` renders theme and card-back swatches. `pickTheme()` sets `data-theme` attribute on body. `pickIngameCardBack()` updates card-back color and re-renders.

### Feature: Board themes

- **`app/static/css/style.css`**: 5 theme variants via `body[data-theme]`: green (default), navy, burgundy, purple, dark — each overrides `--felt`, `--felt-dark`, `--felt-shadow` CSS custom properties.
- **`app/static/js/app.js`**: `BOARD_THEMES` array with name/key/color. `pickTheme()` applies `data-theme` attribute.

### Feature: Card size slider

- **`app/static/js/app.js`**: Range input (50–100px) updates `--card-w` and `--card-h` CSS custom properties in real-time via `oninput`. Height auto-scales proportionally (100/70 ratio).

### Feature: Club Radio (chiptune music)

- **`app/static/js/app.js`**: `chiptunePlayer` object using Web Audio API. 3 procedural tracks: "Lobby Lounge" (105 BPM, C major), "Card Shuffle" (130 BPM, jazzy), "High Stakes" (170 BPM, energetic). Square wave oscillators with gain envelope. Random track selection on start. Loop via setTimeout. Toggle checkbox starts/stops playback.
- **`app/static/css/style.css`**: Toggle switch styling (`.toggle-label`, `.toggle-slider`) with green checked state.

### Feature: Big Gin declaration

- **`app/config.py`**: Added `BIG_GIN_BONUS = 31`.
- **`app/services/gin_engine.py`**: New `big_gin()` function validates all 11 cards form melds (deadwood 0 with full hand) and resolves via `_resolve_big_gin()`. No discard required.
- **`app/services/game_manager.py`**: Added `big_gin` action handler.
- **`app/static/js/app.js`**: Big Gin button shown in green when `can_big_gin` is true. Added `doBigGin()`. Round modal shows "BIG GIN!" for the method.

### Feature: Conditional knock/gin/big-gin buttons

- **`app/services/connection_manager.py`**: `send_state_to_lobby()` now computes `knock_cards` (card IDs where discarding gives deadwood ≤ 10), `gin_cards` (deadwood == 0), and `can_big_gin` (all 11 cards form melds). Only computed during discard phase for the current player.
- **`app/static/js/app.js`**: `renderActionButtons()` now conditionally shows Knock button only when `knock_cards` is non-empty and enables it only when selected card is in the list. Same for Gin. Big Gin button appears independently (no card selection needed).

### Feature: Discard-from-discard restriction with red X indicator

- **`app/models/game_state.py`**: Added `drawn_from_discard_id: str | None = None` field.
- **`app/services/gin_engine.py`**: `draw_discard()` sets `drawn_from_discard_id` to the drawn card's ID. `draw_stock()` clears it. `discard_card()`, `knock()`, and `declare_gin()` reject the drawn-from-discard card. `deal_round()` resets it. Field cleared on turn change.
- **`app/services/connection_manager.py`**: Sends `drawn_from_discard_id` in state payload. Excludes it from knock/gin card lists.
- **`app/static/js/app.js`**: `renderPlayerHand()` shows red ✖ on the restricted card. `renderActionButtons()` disables Discard for that card with warning message.
- **`app/static/css/style.css`**: Styled `.no-discard-x` indicator positioned at card bottom center.

### Feature: Pre-match settings screen with card-back color picker

- **`app/models/lobby.py`**: Added `ready_players: set` and `card_back_colors: dict` fields.
- **`app/routes/ws.py`**: Replaced auto-start logic with `show_settings` flow. New handlers for `update_settings` (broadcasts color changes) and `player_ready` (tracks readiness, starts game when both ready).
- **`app/static/index.html`**: Added `#settings-screen` with color swatches container, player status area, and Ready button.
- **`app/static/css/style.css`**: Full settings screen styling: `.settings-card`, `.color-swatch` with selected state, `.settings-player-row` with color dot and ready badge.
- **`app/static/js/app.js`**: Added `CARD_BACK_OPTIONS` array (6 colors), `renderSettings()`, `pickCardBack()`. Handles `show_settings` and `settings_update` messages. Card-back colors applied to opponent hand and stock pile via inline gradient styles. Added `darkenColor()` utility.

### Feature: Turn change animation

- **`app/static/css/style.css`**: Enlarged turn indicator (padding 10px 28px, font-size 16px). Added `.my-turn` (green glow), `.not-my-turn` (dimmed), and `.turn-flash` classes. `@keyframes turnFlash` scales up with intensified glow.
- **`app/static/js/app.js`**: Added `prevIsMyTurn` state tracking. Detects turn transitions in `state_sync` handler. `triggerTurnFlash()` adds/removes animation class. Turn indicator gets appropriate class based on turn state.

### Fix: Strategy advisor auto-update

- **`app/static/js/app.js`**: `state_sync` handler now checks if hint panel is open and automatically calls `fetchHint()` on every state update.

### Feature: Visual meld highlighting on cards

- **`app/services/connection_manager.py`**: `send_state_to_lobby()` now computes `best_melds()` for each player's hand and sends a `meld_groups` map (card_id -> group index) alongside `my_deadwood`.
- **`app/static/js/app.js`**: `renderPlayerHand()` applies color-coded highlights: each meld group gets a unique tinted bottom gradient and colored bottom border (blue, red, green, yellow, purple cycling). Deadwood cards are slightly dimmed. Added `MELD_COLORS` and `MELD_BORDERS` arrays.
- **`app/static/css/style.css`**: `.is-deadwood` cards at 80% opacity, `.in-meld` at full opacity.

### Fix: Discard buttons not enabling on card select + deadwood counter

- **`app/static/js/app.js`**: `selectCard()` now also calls `renderActionButtons()` so Discard/Knock/Gin buttons properly enable when a card is selected. Previously only `renderPlayerHand()` was called, leaving buttons permanently disabled.
- **`app/services/connection_manager.py`**: `send_state_to_lobby()` now includes `my_deadwood` (computed via `deadwood_value()`) in each player's personalized state payload.
- **`app/static/js/app.js`**: `renderGame()` updates a deadwood counter element showing current deadwood value. Highlights green at 0, gold when knockable (<=10).
- **`app/static/index.html`**: Added `.player-info-row` wrapper with `#deadwood-counter` element next to player name.
- **`app/static/css/style.css`**: Styled `.deadwood-counter` pill badge with `.low` and `.knockable` color variants.

### Feature: First-turn pass, move logging, Krusherdom hints

**First-turn upcard pass mechanic:**
- `app/models/game_state.py` — Added `first_turn_passes` field to GameState.
- `app/services/gin_engine.py` — New `first_draw` phase: non-dealer gets "Take" or "Pass" on the upcard; if they pass, dealer gets the same choice; if both pass, non-dealer enters normal draw phase. `draw_stock` blocked during `first_draw`. `draw_discard` allowed during `first_draw` (to take the upcard). Added `pass_upcard()` function.
- `app/static/js/app.js` — New action buttons for `first_draw` phase: "Take the [card]?" with Take/Pass buttons. Stock pile only clickable in normal `draw` phase. Improved discard phase prompt: "Select a card from your hand to discard" shown when no card selected.

**Server-side move logging:**
- `app/services/game_manager.py` — Added Python `logging` with `[GIN]` prefix. Logs every action BEFORE (player, action, payload, current phase/turn/has_drawn/hand_size) and AFTER (resulting phase/turn/has_drawn/hand_size). Rejected actions logged as WARNING with reason.

**Krusherdom strategy advisor:**
- `app/services/gin_engine.py` — New `generate_hint()` function: analyzes hand for melds/deadwood, advises on draw (take discard vs draw stock), advises on discard (which card minimizes deadwood), flags knock/gin opportunities.
- `app/routes/http.py` — New `GET /api/hint?token=...` endpoint: returns hint analysis for the authenticated player's current hand.
- `app/static/js/app.js` — Hint toggle (purple star icon, top-left) only visible when `myName === "Krusherdom"` and game screen is active. Clicking fetches `/api/hint` and displays analysis in a slide-out panel. `initHint()` added to init.
- `app/static/css/style.css` — Hint panel styles: purple gradient theme, slides from left, `.hint-heading`, `.hint-detail`, `.hint-action`, `.hint-line` formatting.
- `app/static/index.html` — Hint toggle button and panel HTML added.

### Feature: Drag-and-drop card reordering + Help panel

- **`app/static/js/app.js`**: Added `localHandOrder` array for client-side card arrangement. New cards from draws are appended; removed cards are pruned. Full HTML5 drag-and-drop with `dragstart`/`dragover`/`drop` events to reorder cards. Added `sortByRank()` and `sortBySuit()` helpers. Added `initHelp()` for slide-out panel toggle.
- **`app/static/css/style.css`**: Drag visual feedback (`.dragging`, `.drag-over-left`, `.drag-over-right`), sort button styling (`.hand-controls`, `.btn-tiny`), slide-out help panel (`.help-panel`, `.help-toggle`) with smooth transition.
- **`app/static/index.html`**: Added "Sort by Rank" / "Sort by Suit" buttons above player hand. Added `?` help toggle button (fixed top-right) and full rules help panel with sections: Objective, Card Values, Melds, Turn Structure, Ending a Round, Scoring, Controls, Disconnection.

### Fix: Host not notified when opponent joins lobby

- **`app/routes/ws.py`**: Changed `lobby_update` on WS connect to broadcast to ALL players in the lobby, not just the connecting player. Previously the host never received the update showing the second player joined.
- **`app/static/js/app.js`**: `state_sync` handler now auto-transitions to game screen if not already there, as a safety net in case `match_started` was missed.

### Fix: Stale session restore and lobby leave button

- **`app/static/js/app.js`**: WS `onclose` now checks for server rejection codes (4000-4099) and calls `resetToHome()` instead of endlessly retrying. Fixes infinite reconnect loop after server restart.
- **`app/static/js/app.js`**: Moved leave button `onclick` binding out of `renderLobby()` to top-level so it always works, even when `lobbyData` is null (stale restore).

### Fix: WebSocket "accept" ordering bug

- **`app/routes/ws.py`**: Moved `await ws.accept()` to run immediately when the WebSocket endpoint is hit, before calling `ws.receive_text()`. Previously the code tried to read the hello message before accepting the handshake, causing "WebSocket is not connected. Need to call accept first" errors.
- **`app/services/connection_manager.py`**: Removed duplicate `await ws.accept()` from `ConnectionManager.connect()` since acceptance now happens in the route handler.

---

### Initial build — Full MVP implementation

**Project scaffolding:**
- Created directory structure: `app/models/`, `app/services/`, `app/routes/`, `app/static/`, `app/templates/`
- Added `requirements.txt` (FastAPI, Uvicorn, Jinja2)
- Added `run.py` entry point
- Added `.gitignore`

**Config (`app/config.py`):**
- All game constants: reconnect timeout (30s), match target score (100), lobby code length (4), server host/port, heartbeat interval, gin/knock/undercut bonuses, max deadwood to knock (10)

**Data models (`app/models/`):**
- `card.py` — Card dataclass, deck creation, shuffling, rank/suit constants
- `player.py` — Player dataclass with session tokens, connection tracking, seat index
- `lobby.py` — Lobby dataclass with status management, join code, player list
- `game_state.py` — GameState with hands, piles, scores, phases; RoundResult for end-of-round data; per-player state serialization

**Gin Rummy engine (`app/services/gin_engine.py`):**
- Pure rules engine, no IO dependencies
- Deal, draw from stock/discard, discard, knock, declare gin
- Meld detection: sets (3-4 same rank) and runs (3+ consecutive same suit)
- Deadwood calculation via brute-force optimal meld selection
- Knock validation (deadwood <= 10), gin validation (deadwood == 0)
- Undercut detection and scoring
- Wall detection (stock exhausted = draw)
- Round/match progression, configurable target score

**Services:**
- `lobby_manager.py` — Create/join/leave lobbies, lobby code generation, session token mapping, forfeit logic, joinable lobby listing
- `connection_manager.py` — WebSocket tracking per player, disconnect/reconnect with 30s timer, per-player state broadcasting, heartbeat
- `game_manager.py` — Action routing (draw, discard, knock, gin, next_round), error handling, player ID to display name mapping in action log

**Routes:**
- `http.py` — REST API: `GET /api/lobbies`, `POST /api/lobbies`, `POST /api/lobbies/join`, `POST /api/lobbies/{code}/leave`, `GET /api/lobbies/{code}`
- `ws.py` — WebSocket endpoint `/ws`: hello/auth, heartbeat, player actions, leave, disconnect/reconnect with opponent notification and forfeit timer

**Frontend (`app/static/`):**
- `index.html` — Single-page app with 3 screens (Home, Lobby, Game) + modal overlay + banner
- `css/style.css` — Card-table felt theme, playing card visuals, responsive layout, score panel, action log, turn indicator, banners, modals
- `js/app.js` — Full client: API calls, WebSocket management, screen transitions, lobby list polling, card selection, game rendering, round/match modals, session restore from localStorage, reconnect handling

**App entry (`app/main.py`):**
- FastAPI app with static file serving, shared service instances, route registration
