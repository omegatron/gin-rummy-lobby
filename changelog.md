# Changelog

## v0.6.0 — Settings Toggles, Drag Polish & Animated Back Fixes (2026-03-12)

- **Poke cooldown reduced**: 5s → 3s for faster poking
- **Meld display toggles**: In-game settings toggles for "Show Meld Groups" (highlighting + gaps) and "Preserve Hand Order" (local card arrangement)
- **Drag gap animation**: Cards ease apart when dragging a card between them, clearly showing the drop target
- **Animated card back fixes**: Fixed missing CSS selectors for swatch previews (starfield stars, hidden crosshatch overlay, selected border state)

## v0.5.0 — Poke, Meld Spacing & Radio Fixes (2026-03-12)

- **Poke button**: Send a Navi-like "Hey, listen!" sound to remind your opponent it's their turn (3s cooldown)
- **Radio skip fix**: Skipping tracks no longer plays new track over old one — all oscillators force-stopped on skip
- **Radio auto-continue**: Tracks now advance to the next song automatically when one finishes
- **Meld spacing**: Visual gaps between different meld groups in your hand for clearer card organization
- **Preserved hand arrangement**: Manually positioned melds stay in place; meld gaps respect user's card order

## v0.4.0 — Animated Backs, Fireworks & Radio (2026-03-11)

- **Card layout fix**: Player hand stays in a single row (no wrapping); horizontal scroll if cards overflow at large sizes
- **Club Radio skip & track name**: Shows current track name, skip button to cycle through songs
- **Animated card backs**: 3 CSS-animated options — Gradient Shift, Holographic Shimmer, Starfield (no external assets)
- **Big Gin fireworks**: Canvas particle fireworks with sparkle trails on Big Gin declaration

## v0.3.0 — Visual Overhaul & In-Game Settings (2026-03-11)

- **4-color suits**: Hearts red, Diamonds blue, Clubs green, Spades black — much easier to distinguish
- **Larger suit symbols**: Card suit icons significantly enlarged for readability
- **Drawn card glow**: Newly drawn card from stock glows twice with gold highlight
- **Redacted action log**: Discarded card names hidden ("####") unless they're the current top of discard pile
- **In-game settings panel**: Gear icon button with slide-out panel for live settings
- **Board themes**: 5 felt color themes (Green, Navy, Burgundy, Purple, Dark) — client-side only
- **Card size slider**: Adjustable card dimensions via range slider (50px–100px width)
- **In-game card-back color**: Change card-back color during gameplay
- **Club Radio**: Toggle-able procedural chiptune music (3 tracks) via Web Audio API square wave synthesis

## v0.2.0 — Game Polish & Settings (2026-03-11)

- **Big Gin**: New action — declare Big Gin when all 11 cards form melds (no discard, 31-point bonus)
- **Conditional knock/gin buttons**: Knock/Gin buttons only appear when valid; Big Gin button shown when eligible
- **Discard restriction**: Cannot discard a card just drawn from the discard pile; red X indicator shown on restricted card
- **Pre-match settings screen**: Card-back color picker (6 colors) with ready system before game starts
- **Turn change animation**: Larger turn indicator with flash/glow animation on turn transitions
- **Strategy advisor auto-update**: Hint panel refreshes automatically on every state change
- **Card-back colors**: Customizable card-back colors shown on opponent hands and stock pile

## v0.1.0 — Initial MVP (2026-03-11)

Full implementation of the Gin Rummy LAN web app:

- **Backend**: FastAPI + WebSocket server with server-authoritative game logic
- **Gin Rummy engine**: Complete rules — deal, draw, discard, knock, gin, undercut, meld/deadwood calculation, round & match scoring
- **Lobby system**: Create/join/leave lobbies, join codes, lobby list, multiple simultaneous lobbies
- **Realtime**: WebSocket-based state sync, heartbeat, disconnect/reconnect with 30s grace period and forfeit
- **Frontend**: Card-table felt UI, playing card visuals, per-player board orientation, action log, score panel, turn indicators, round/match modals
- **Session handling**: localStorage-based session restore for reconnection
