/* ── Gin Rummy Client ─────────────────────────────────────────────── */

const SUIT_SYMBOLS = { H: "\u2665", D: "\u2666", C: "\u2663", S: "\u2660" };

// ── State ────────────────────────────────────────────────────────────
let ws = null;
let sessionToken = null;
let playerId = null;
let lobbyCode = null;
let lobbyData = null;
let gameState = null;
let selectedCard = null;
let myName = "";
let reconnectTimer = null;
let localHandOrder = [];       // client-side card order (card_ids)
let dragSrcIndex = null;       // index of card being dragged
let prevIsMyTurn = null;       // track turn transitions for flash effect
let selectedCardBackColor = "#c0392b";  // default card back color
let justDrawnCardId = null;    // glow effect on newly drawn card
let justDrawnTimer = null;
let lastPokeTime = 0;          // poke cooldown
let showMeldGroups = true;     // auto-show meld highlighting + gaps
let preserveMeldOrder = true;  // auto-preserve meld arrangement

// ── DOM refs ─────────────────────────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// Screens
const homeScreen = $("#home-screen");
const lobbyScreen = $("#lobby-screen");
const settingsScreen = $("#settings-screen");
const gameScreen = $("#game-screen");

// Home
const nameInput = $("#name-input");
const createBtn = $("#create-btn");
const joinCodeInput = $("#join-code-input");
const joinBtn = $("#join-btn");
const lobbyList = $("#lobby-list");
const homeError = $("#home-error");

// Lobby
const lobbyCodeDisplay = $("#lobby-code-display");
const lobbyPlayersEl = $("#lobby-players");
const lobbyLeaveBtn = $("#lobby-leave-btn");
const lobbyStatus = $("#lobby-status");

// Game
const opponentName = $("#opponent-name");
const opponentHand = $("#opponent-hand");
const stockPile = $("#stock-pile");
const stockCount = $("#stock-count");
const discardPile = $("#discard-pile");
const playerHand = $("#player-hand");
const playerNameLabel = $("#player-name-label");
const turnIndicator = $("#turn-indicator");
const scorePanel = $("#score-panel-body");
const actionLog = $("#action-log-body");
const actionButtons = $("#action-buttons");

// Banners & modals
const banner = $("#banner");
const modalOverlay = $("#modal-overlay");
const modalContent = $("#modal-content");

// ── Screen management ────────────────────────────────────────────────
function showScreen(screen) {
    $$(".screen").forEach((s) => s.classList.remove("active"));
    screen.classList.add("active");
}

// ── API helpers ──────────────────────────────────────────────────────
async function api(method, path, body) {
    const opts = { method, headers: { "Content-Type": "application/json" } };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`/api${path}`, opts);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
}

// ── WebSocket ────────────────────────────────────────────────────────
function connectWS() {
    if (ws && ws.readyState <= 1) return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${location.host}/ws`);

    ws.onopen = () => {
        ws.send(JSON.stringify({
            type: "hello",
            payload: { session_token: sessionToken, lobby_code: lobbyCode },
        }));
        hideBanner();
        if (reconnectTimer) clearInterval(reconnectTimer);
        reconnectTimer = setInterval(() => {
            if (ws && ws.readyState === 1) {
                ws.send(JSON.stringify({ type: "heartbeat", payload: { ts: Date.now() } }));
            }
        }, 5000);
    };

    ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        handleMessage(msg);
    };

    ws.onclose = (e) => {
        if (e.code >= 4000 && e.code <= 4099) {
            resetToHome();
            return;
        }
        showBanner("Connection lost. Reconnecting...", "warning");
        setTimeout(connectWS, 2000);
    };

    ws.onerror = () => {};
}

function handleMessage(msg) {
    switch (msg.type) {
        case "lobby_update":
            lobbyData = msg.payload;
            renderLobby();
            break;
        case "show_settings":
            showScreen(settingsScreen);
            renderSettings(msg.payload);
            break;
        case "settings_update":
            renderSettings(msg.payload);
            break;
        case "match_started":
            showScreen(gameScreen);
            break;
        case "state_sync": {
            const wasMyTurn = prevIsMyTurn;
            gameState = msg.payload;
            if (!gameScreen.classList.contains("active")) {
                showScreen(gameScreen);
            }
            renderGame();
            // Detect turn transition → flash
            if (wasMyTurn === false && gameState.is_my_turn === true) {
                triggerTurnFlash();
            }
            prevIsMyTurn = gameState.is_my_turn;
            if (gameState.phase === "round_over" || gameState.phase === "match_over") {
                if (gameState.round_result && gameState.round_result.method === "big_gin") {
                    showFireworks();
                }
                showRoundModal();
            }
            // Auto-update hint panel if open
            const hintPanel = document.getElementById("hint-panel");
            if (hintPanel && hintPanel.classList.contains("open")) {
                fetchHint();
            }
            break;
        }
        case "poked":
            playPokeSound();
            showBanner(`${msg.payload.from} poked you!`, "info");
            setTimeout(hideBanner, 2500);
            break;
        case "player_disconnected":
            showBanner(`${msg.payload.display_name} disconnected. Waiting ${msg.payload.timeout}s...`, "warning");
            break;
        case "player_reconnected":
            hideBanner();
            break;
        case "match_end":
            showMatchEndModal(msg.payload);
            break;
        case "error":
            showBanner(msg.payload.message, "warning");
            setTimeout(hideBanner, 3000);
            break;
    }
}

function sendAction(action, extra = {}) {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify({
        type: "player_action",
        payload: { action, ...extra },
    }));
}

// ── Home screen ──────────────────────────────────────────────────────
function initHome() {
    const saved = localStorage.getItem("gin_name");
    if (saved) nameInput.value = saved;

    createBtn.onclick = async () => {
        const name = nameInput.value.trim();
        if (!name) { homeError.textContent = "Enter your name."; return; }
        homeError.textContent = "";
        try {
            const data = await api("POST", "/lobbies", { display_name: name });
            enterLobby(data, name);
        } catch (e) {
            homeError.textContent = e.message;
        }
    };

    joinBtn.onclick = async () => {
        const name = nameInput.value.trim();
        const code = joinCodeInput.value.trim().toUpperCase();
        if (!name) { homeError.textContent = "Enter your name."; return; }
        if (!code) { homeError.textContent = "Enter a lobby code."; return; }
        homeError.textContent = "";
        try {
            const data = await api("POST", "/lobbies/join", { display_name: name, join_code: code });
            enterLobby(data, name);
        } catch (e) {
            homeError.textContent = e.message;
        }
    };

    refreshLobbies();
    setInterval(refreshLobbies, 4000);
}

async function refreshLobbies() {
    try {
        const lobbies = await api("GET", "/lobbies");
        renderLobbyList(lobbies);
    } catch (e) { /* ignore */ }
}

function renderLobbyList(lobbies) {
    if (!lobbies.length) {
        lobbyList.innerHTML = '<div style="color:var(--text-dim);font-size:13px;padding:8px;">No open lobbies</div>';
        return;
    }
    lobbyList.innerHTML = lobbies.map((l) => `
        <div class="lobby-item">
            <span>${l.players[0]?.display_name || "?"}'s lobby</span>
            <span class="code">${l.join_code}</span>
            <button class="btn btn-secondary" onclick="quickJoin('${l.join_code}')" style="padding:4px 12px;font-size:12px;">Join</button>
        </div>
    `).join("");
}

window.quickJoin = async (code) => {
    const name = nameInput.value.trim();
    if (!name) { homeError.textContent = "Enter your name first."; return; }
    homeError.textContent = "";
    try {
        const data = await api("POST", "/lobbies/join", { display_name: name, join_code: code });
        enterLobby(data, name);
    } catch (e) {
        homeError.textContent = e.message;
    }
};

function enterLobby(data, name) {
    sessionToken = data.player.session_token;
    playerId = data.player.player_id;
    lobbyCode = data.lobby.join_code;
    lobbyData = data.lobby;
    myName = name;
    localStorage.setItem("gin_name", name);
    localStorage.setItem("gin_session", sessionToken);
    localStorage.setItem("gin_lobby", lobbyCode);
    showScreen(lobbyScreen);
    renderLobby();
    connectWS();
}

// ── Lobby screen ─────────────────────────────────────────────────────
lobbyLeaveBtn.onclick = () => {
    if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: "leave_lobby", payload: {} }));
    }
    resetToHome();
};

function renderLobby() {
    if (!lobbyData) return;
    lobbyCodeDisplay.textContent = lobbyData.join_code || lobbyCode;

    const players = lobbyData.players || [];
    let html = "";
    for (let i = 0; i < 2; i++) {
        const p = players[i];
        if (p) {
            html += `
                <div class="lobby-player-slot">
                    <span class="seat-label">Seat ${i + 1}</span>
                    <span class="player-name">${p.display_name}</span>
                    <span class="status-indicator connected"></span>
                </div>`;
        } else {
            html += `
                <div class="lobby-player-slot empty">
                    <span class="seat-label">Seat ${i + 1}</span>
                    <span class="player-name">Waiting<span class="waiting-dots"></span></span>
                    <span class="status-indicator waiting"></span>
                </div>`;
        }
    }
    lobbyPlayersEl.innerHTML = html;
    lobbyStatus.textContent = players.length === 2 ? "Starting game..." : "Waiting for opponent...";
}

function resetToHome() {
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    if (reconnectTimer) clearInterval(reconnectTimer);
    sessionToken = null;
    playerId = null;
    lobbyCode = null;
    lobbyData = null;
    gameState = null;
    selectedCard = null;
    localHandOrder = [];
    prevIsMyTurn = null;
    localStorage.removeItem("gin_session");
    localStorage.removeItem("gin_lobby");
    hideBanner();
    hideModal();
    showScreen(homeScreen);
    // Hide hint panel
    const hintToggle = document.getElementById("hint-toggle");
    if (hintToggle) hintToggle.style.display = "none";
}

// ── Game screen ──────────────────────────────────────────────────────
function renderGame() {
    if (!gameState) return;

    const names = gameState.player_names || {};
    const myTurn = gameState.is_my_turn;
    const phase = gameState.phase;
    const canDraw = myTurn && (phase === "draw" || phase === "first_draw");

    // Opponent
    const oppIds = Object.keys(names).filter((id) => id !== playerId);
    const oppId = oppIds[0];
    opponentName.textContent = names[oppId] || "Opponent";
    // Card back colors
    const cbColors = gameState.card_back_colors || {};
    const oppBackColor = cbColors[oppId] || "#c0392b";
    const myBackColor = cbColors[playerId] || selectedCardBackColor;
    opponentHand.innerHTML = Array(gameState.opponent_hand_count).fill(
        `<div class="card-back ${cardBackClass(oppBackColor)}" style="${cardBackStyle(oppBackColor)}"></div>`
    ).join("");

    // Player name + deadwood counter
    playerNameLabel.textContent = myName;
    const dwCounter = document.getElementById("deadwood-counter");
    if (dwCounter && gameState.my_deadwood != null) {
        const dw = gameState.my_deadwood;
        dwCounter.textContent = `Deadwood: ${dw}`;
        dwCounter.className = "deadwood-counter" + (dw === 0 ? " low" : dw <= 10 ? " knockable" : "");
    }

    // Player hand
    renderPlayerHand();

    // Stock pile — only clickable during normal "draw" phase, NOT first_draw
    const canDrawStock = myTurn && phase === "draw";
    stockCount.textContent = gameState.stock_count;
    // Apply card back to stock pile
    stockPile.className = "stock-pile-visual " + cardBackClass(myBackColor);
    if (!isAnimatedBack(myBackColor)) {
        stockPile.style.background = `linear-gradient(135deg, ${myBackColor} 0%, ${darkenColor(myBackColor)} 100%)`;
    } else {
        stockPile.style.background = "";
    }
    stockPile.onclick = () => {
        if (canDrawStock) sendAction("draw_stock");
    };
    stockPile.style.cursor = canDrawStock ? "pointer" : "default";
    stockPile.style.opacity = canDrawStock ? "1" : ".7";

    // Discard pile — clickable during draw OR first_draw
    renderDiscardPile();
    discardPile.onclick = () => {
        if (canDraw) sendAction("draw_discard");
    };
    discardPile.style.cursor = canDraw ? "pointer" : "default";

    // Turn indicator
    turnIndicator.classList.remove("my-turn", "not-my-turn");
    if (phase === "round_over" || phase === "match_over") {
        turnIndicator.textContent = phase === "match_over" ? "Match Over" : "Round Over";
    } else if (myTurn) {
        turnIndicator.textContent = "Your Turn";
        turnIndicator.classList.add("my-turn");
    } else {
        turnIndicator.textContent = `${names[oppId] || "Opponent"}'s Turn`;
        turnIndicator.classList.add("not-my-turn");
    }

    // Scores
    renderScores(names);

    // Action log
    renderActionLog();

    // Action buttons
    renderActionButtons(myTurn, phase);

    // Krusherdom hint toggle visibility
    updateHintVisibility();
}

function syncLocalHandOrder() {
    const serverHand = gameState.hand || [];
    const serverIds = new Set(serverHand.map((c) => c.card_id));
    if (!preserveMeldOrder) {
        // Don't preserve local arrangement — use server order but detect new cards
        const prevSet = new Set(localHandOrder);
        localHandOrder = serverHand.map((c) => c.card_id);
        const newCards = localHandOrder.filter((id) => !prevSet.has(id));
        if (newCards.length === 1) {
            justDrawnCardId = newCards[0];
            if (justDrawnTimer) clearTimeout(justDrawnTimer);
            justDrawnTimer = setTimeout(() => { justDrawnCardId = null; }, 900);
        }
        return;
    }
    localHandOrder = localHandOrder.filter((id) => serverIds.has(id));
    const localSet = new Set(localHandOrder);
    const newCards = [];
    for (const c of serverHand) {
        if (!localSet.has(c.card_id)) {
            localHandOrder.push(c.card_id);
            newCards.push(c.card_id);
        }
    }
    // Glow the newly drawn card (only if exactly 1 new card — a draw, not initial deal)
    if (newCards.length === 1) {
        justDrawnCardId = newCards[0];
        if (justDrawnTimer) clearTimeout(justDrawnTimer);
        justDrawnTimer = setTimeout(() => { justDrawnCardId = null; }, 900);
    }
}

function getOrderedHand() {
    const cardMap = {};
    for (const c of gameState.hand || []) cardMap[c.card_id] = c;
    return localHandOrder.map((id) => cardMap[id]).filter(Boolean);
}

const MELD_COLORS = [
    "rgba(52,152,219,.25)",   // blue
    "rgba(231,76,60,.25)",    // red
    "rgba(46,204,113,.25)",   // green
    "rgba(241,196,15,.25)",   // yellow
    "rgba(155,89,182,.25)",   // purple
];
const MELD_BORDERS = [
    "rgba(52,152,219,.7)",
    "rgba(231,76,60,.7)",
    "rgba(46,204,113,.7)",
    "rgba(241,196,15,.7)",
    "rgba(155,89,182,.7)",
];

function renderPlayerHand() {
    syncLocalHandOrder();
    const hand = getOrderedHand();
    const meldGroups = showMeldGroups ? (gameState.meld_groups || {}) : {};
    const noDiscardId = gameState.drawn_from_discard_id;
    playerHand.innerHTML = hand.map((c, i) => {
        const suitClass = "suit-" + c.suit;
        const sym = SUIT_SYMBOLS[c.suit];
        const sel = selectedCard === c.card_id ? "selected" : "";
        const drawnClass = c.card_id === justDrawnCardId ? "just-drawn" : "";
        const meldIdx = meldGroups[c.card_id];
        const prevMeldIdx = i > 0 ? meldGroups[hand[i - 1].card_id] : undefined;
        const needsGap = showMeldGroups && i > 0 && meldIdx !== prevMeldIdx && !(meldIdx == null && prevMeldIdx == null);
        const gapClass = needsGap ? "meld-gap" : "";
        const isMeld = meldIdx != null;
        const meldClass = showMeldGroups ? (isMeld ? "in-meld" : "is-deadwood") : "";
        const meldStyle = (showMeldGroups && isMeld)
            ? `background:linear-gradient(180deg, var(--card-white) 60%, ${MELD_COLORS[meldIdx % MELD_COLORS.length]});border-bottom:3px solid ${MELD_BORDERS[meldIdx % MELD_BORDERS.length]};`
            : "";
        const noDiscardX = (c.card_id === noDiscardId) ? '<div class="no-discard-x">\u2716</div>' : "";
        return `
            <div class="card ${suitClass} ${sel} ${drawnClass} ${meldClass} ${gapClass}" data-card-id="${c.card_id}" data-index="${i}"
                 draggable="true" onclick="selectCard('${c.card_id}')" style="${meldStyle}">
                <div class="card-corner">${c.rank}<br>${sym}</div>
                <div class="card-rank">${c.rank}</div>
                <div class="card-suit">${sym}</div>
                <div class="card-corner-br">${c.rank}<br>${sym}</div>
                ${noDiscardX}
            </div>`;
    }).join("");
    bindDragEvents();
}

function bindDragEvents() {
    const cards = playerHand.querySelectorAll(".card[draggable]");
    cards.forEach((card) => {
        card.addEventListener("dragstart", (e) => {
            dragSrcIndex = parseInt(card.dataset.index);
            card.classList.add("dragging");
            e.dataTransfer.effectAllowed = "move";
        });
        card.addEventListener("dragend", () => {
            card.classList.remove("dragging");
            cards.forEach((c) => {
                c.classList.remove("drag-over-left", "drag-over-right", "drag-gap-left", "drag-gap-right");
            });
            dragSrcIndex = null;
        });
        card.addEventListener("dragover", (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            const targetIdx = parseInt(card.dataset.index);
            if (targetIdx === dragSrcIndex) return;
            cards.forEach((c) => {
                c.classList.remove("drag-over-left", "drag-over-right", "drag-gap-left", "drag-gap-right");
            });
            if (targetIdx < dragSrcIndex) {
                card.classList.add("drag-over-left", "drag-gap-left");
            } else {
                card.classList.add("drag-over-right", "drag-gap-right");
            }
        });
        card.addEventListener("dragleave", () => {
            card.classList.remove("drag-over-left", "drag-over-right", "drag-gap-left", "drag-gap-right");
        });
        card.addEventListener("drop", (e) => {
            e.preventDefault();
            const targetIdx = parseInt(card.dataset.index);
            if (dragSrcIndex === null || targetIdx === dragSrcIndex) return;
            const moving = localHandOrder.splice(dragSrcIndex, 1)[0];
            localHandOrder.splice(targetIdx, 0, moving);
            renderPlayerHand();
        });
    });
}

window.selectCard = (cardId) => {
    selectedCard = selectedCard === cardId ? null : cardId;
    renderPlayerHand();
    // Re-render action buttons so Discard/Knock/Gin enable/disable with selection
    if (gameState) {
        renderActionButtons(gameState.is_my_turn, gameState.phase);
    }
};

// ── Sort helpers ─────────────────────────────────────────────────────
const RANK_ORDER = { A:0, "2":1, "3":2, "4":3, "5":4, "6":5, "7":6, "8":7, "9":8, "10":9, J:10, Q:11, K:12 };
const SUIT_ORDER = { H:0, D:1, C:2, S:3 };

window.sortByRank = () => {
    const cardMap = {};
    for (const c of gameState.hand || []) cardMap[c.card_id] = c;
    localHandOrder.sort((a, b) => {
        const ca = cardMap[a], cb = cardMap[b];
        return (RANK_ORDER[ca.rank] - RANK_ORDER[cb.rank]) || (SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit]);
    });
    renderPlayerHand();
};

window.sortBySuit = () => {
    const cardMap = {};
    for (const c of gameState.hand || []) cardMap[c.card_id] = c;
    localHandOrder.sort((a, b) => {
        const ca = cardMap[a], cb = cardMap[b];
        return (SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit]) || (RANK_ORDER[ca.rank] - RANK_ORDER[cb.rank]);
    });
    renderPlayerHand();
};

function renderDiscardPile() {
    const top = gameState.discard_top;
    if (top) {
        const suitClass = "suit-" + top.suit;
        const sym = SUIT_SYMBOLS[top.suit];
        discardPile.className = "discard-pile-visual has-card";
        discardPile.innerHTML = `
            <div class="discard-card-display ${suitClass}">
                <div style="font-size:16px;font-weight:700;">${top.rank}</div>
                <div style="font-size:26px;">${sym}</div>
            </div>`;
    } else {
        discardPile.className = "discard-pile-visual";
        discardPile.innerHTML = '<span style="color:var(--text-dim);font-size:11px;">DISCARD</span>';
    }
}

function renderScores(names) {
    const scores = gameState.match_scores || {};
    let html = "";
    for (const [pid, score] of Object.entries(scores)) {
        const name = names[pid] || pid;
        const isMe = pid === playerId;
        html += `<div class="score-row">
            <span>${isMe ? "You" : name}</span>
            <span class="score-val">${score}</span>
        </div>`;
    }
    html += `<div class="score-row" style="margin-top:6px;border-top:1px solid rgba(255,255,255,.1);padding-top:6px;">
        <span style="font-size:11px;color:var(--text-dim);">Round</span>
        <span style="font-size:11px;color:var(--text-dim);">${gameState.round_number}</span>
    </div>`;
    scorePanel.innerHTML = html;
}

function renderActionLog() {
    const log = gameState.action_log || [];
    const topId = gameState.discard_top ? gameState.discard_top.card_id : null;
    actionLog.innerHTML = log.map((e) => {
        let display = e;
        // Redact discarded card names if no longer on top of discard pile
        const match = e.match(/discarded (\w+)/);
        if (match && match[1] !== topId) {
            display = e.replace(match[1], "####");
        }
        return `<div class="log-entry">${display}</div>`;
    }).join("");
    actionLog.scrollTop = actionLog.scrollHeight;
}

function renderActionButtons(myTurn, phase) {
    let html = "";
    if (phase === "first_draw" && myTurn) {
        const top = gameState.discard_top;
        const cardLabel = top ? `${top.rank}${SUIT_SYMBOLS[top.suit]}` : "card";
        html += `<span style="color:var(--text-dim);font-size:13px;margin-right:8px;">Take the ${cardLabel}?</span>`;
        html += `<button class="btn btn-primary" onclick="doTakeUpcard()">Take</button>`;
        html += `<button class="btn btn-secondary" onclick="doPassUpcard()">Pass</button>`;
    } else if (phase === "discard" && myTurn) {
        const knockCards = gameState.knock_cards || [];
        const ginCards = gameState.gin_cards || [];
        const canBigGin = gameState.can_big_gin || false;
        const noDiscardId = gameState.drawn_from_discard_id;
        const canDiscardSel = selectedCard && selectedCard !== noDiscardId;
        const canKnockSel = selectedCard && knockCards.includes(selectedCard);
        const canGinSel = selectedCard && ginCards.includes(selectedCard);

        if (!selectedCard) {
            html += '<span style="color:var(--gold);font-size:13px;">Select a card from your hand to discard</span>';
        } else if (selectedCard === noDiscardId) {
            html += '<span style="color:var(--danger);font-size:13px;">Can\'t discard the card you just picked up</span>';
        }
        html += `<button class="btn btn-primary" onclick="doDiscard()" ${!canDiscardSel ? "disabled" : ""}>Discard</button>`;
        if (knockCards.length > 0) {
            html += `<button class="btn btn-secondary" onclick="doKnock()" ${!canKnockSel ? "disabled" : ""}>Knock</button>`;
        }
        if (ginCards.length > 0) {
            html += `<button class="btn btn-secondary" onclick="doGin()" ${!canGinSel ? "disabled" : ""}>Gin</button>`;
        }
        if (canBigGin) {
            html += `<button class="btn btn-primary" onclick="doBigGin()" style="background:var(--success);">Big Gin!</button>`;
        }
    } else if (phase === "draw" && myTurn) {
        html += '<span style="color:var(--text-dim);font-size:13px;">Click Stock or Discard pile to draw</span>';
    } else if (!myTurn && (phase === "draw" || phase === "discard" || phase === "first_draw")) {
        const pokeCooldown = Date.now() - lastPokeTime < 3000;
        html += `<span style="color:var(--text-dim);font-size:13px;margin-right:8px;">Waiting for opponent...</span>`;
        html += `<button class="btn btn-secondary" onclick="doPoke()" ${pokeCooldown ? "disabled" : ""} style="font-size:12px;padding:6px 14px;">Poke</button>`;
    } else if (phase === "round_over") {
        html += `<button class="btn btn-primary" onclick="doNextRound()">Next Round</button>`;
    } else if (phase === "match_over") {
        html += `<button class="btn btn-primary" onclick="doNewGame()">Back to Lobby</button>`;
    }
    actionButtons.innerHTML = html;
}

window.doTakeUpcard = () => {
    sendAction("draw_discard");
};

window.doPassUpcard = () => {
    sendAction("pass_upcard");
};

window.doDiscard = () => {
    if (!selectedCard) return;
    sendAction("discard_card", { card_id: selectedCard });
    selectedCard = null;
};

window.doKnock = () => {
    if (!selectedCard) return;
    sendAction("knock", { card_id: selectedCard });
    selectedCard = null;
};

window.doGin = () => {
    if (!selectedCard) return;
    sendAction("declare_gin", { card_id: selectedCard });
    selectedCard = null;
};

window.doNextRound = () => {
    sendAction("next_round");
    hideModal();
};

window.doBigGin = () => {
    sendAction("big_gin");
};

window.doPoke = () => {
    if (!ws || ws.readyState !== 1) return;
    const now = Date.now();
    if (now - lastPokeTime < 3000) return;
    lastPokeTime = now;
    ws.send(JSON.stringify({ type: "poke", payload: {} }));
    // Re-render to show cooldown state
    if (gameState) renderActionButtons(gameState.is_my_turn, gameState.phase);
};

function playPokeSound() {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    // Navi-like ascending fairy chirp
    const notes = [
        { freq: 1200, time: 0,    dur: 0.08 },
        { freq: 1600, time: 0.09, dur: 0.08 },
        { freq: 2400, time: 0.18, dur: 0.14 },
    ];
    for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = n.freq;
        gain.gain.setValueAtTime(0.18, now + n.time);
        gain.gain.exponentialRampToValueAtTime(0.001, now + n.time + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.time);
        osc.stop(now + n.time + n.dur + 0.01);
    }
    setTimeout(() => ctx.close(), 600);
}

window.doNewGame = () => {
    resetToHome();
};

// ── Turn flash animation ─────────────────────────────────────────────
function triggerTurnFlash() {
    turnIndicator.classList.remove("turn-flash");
    // Force reflow to restart animation
    void turnIndicator.offsetWidth;
    turnIndicator.classList.add("turn-flash");
    turnIndicator.addEventListener("animationend", () => {
        turnIndicator.classList.remove("turn-flash");
    }, { once: true });
}

// ── Color utility ────────────────────────────────────────────────────
function darkenColor(hex) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const f = 0.65;
    return `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;
}

// ── Settings screen ──────────────────────────────────────────────────
const CARD_BACK_OPTIONS = [
    { name: "Red",       id: "#c0392b" },
    { name: "Blue",      id: "#2980b9" },
    { name: "Green",     id: "#27ae60" },
    { name: "Purple",    id: "#8e44ad" },
    { name: "Black",     id: "#2c3e50" },
    { name: "Gold",      id: "#b7950b" },
    { name: "Gradient",  id: "anim-gradient" },
    { name: "Holo",      id: "anim-holo" },
    { name: "Starfield", id: "anim-starfield" },
];

function isAnimatedBack(backId) { return backId && backId.startsWith("anim-"); }

function cardBackStyle(backId) {
    if (isAnimatedBack(backId)) return "";
    const c = backId || "#c0392b";
    return `background:linear-gradient(135deg, ${c} 0%, ${darkenColor(c)} 100%);`;
}

function cardBackClass(backId) {
    return isAnimatedBack(backId) ? backId : "";
}

function renderSettings(payload) {
    const colors = payload.card_back_colors || {};
    const readyList = payload.ready_players || [];
    const names = payload.player_names || {};
    const swatchContainer = document.getElementById("color-swatches");
    const playersContainer = document.getElementById("settings-players");
    const readyBtn = document.getElementById("ready-btn");

    // My current color
    const myColor = colors[playerId] || selectedCardBackColor;
    selectedCardBackColor = myColor;

    // Render swatches
    swatchContainer.innerHTML = CARD_BACK_OPTIONS.map((opt) => {
        const sel = opt.id === myColor ? "selected" : "";
        const cls = cardBackClass(opt.id);
        const style = cardBackStyle(opt.id);
        return `<div class="color-swatch ${sel} ${cls}" style="${style}"
                     onclick="pickCardBack('${opt.id}')" title="${opt.name}"></div>`;
    }).join("");

    // Render players
    let pHtml = "";
    for (const [pid, name] of Object.entries(names)) {
        const pColor = colors[pid] || "#c0392b";
        const isReady = readyList.includes(pid);
        const dotCls = cardBackClass(pColor);
        const dotStyle = cardBackStyle(pColor);
        pHtml += `<div class="settings-player-row">
            <div class="player-color-dot ${dotCls}" style="${dotStyle}"></div>
            <span class="player-name">${name}${pid === playerId ? " (you)" : ""}</span>
            <span class="ready-badge ${isReady ? "ready" : "waiting"}">${isReady ? "Ready" : "Waiting"}</span>
        </div>`;
    }
    playersContainer.innerHTML = pHtml;

    // Ready button state
    const amReady = readyList.includes(playerId);
    readyBtn.disabled = amReady;
    readyBtn.textContent = amReady ? "Waiting for opponent..." : "Ready";
    readyBtn.onclick = () => {
        if (ws && ws.readyState === 1) {
            ws.send(JSON.stringify({ type: "player_ready", payload: {} }));
        }
    };
}

window.pickCardBack = (color) => {
    selectedCardBackColor = color;
    if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: "update_settings", payload: { card_back_color: color } }));
    }
};

// ── Fireworks (Big Gin celebration) ──────────────────────────────────
function showFireworks() {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:fixed;inset:0;z-index:300;pointer-events:none;";
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    const particles = [];
    const colors = ["#ff6b6b","#ffd93d","#6bcb77","#4d96ff","#ff6eb4","#a855f7","#f97316","#06d6a0"];

    // Spawn multiple bursts staggered over time
    for (let burst = 0; burst < 6; burst++) {
        setTimeout(() => {
            const cx = 0.15 * canvas.width + Math.random() * 0.7 * canvas.width;
            const cy = 0.1 * canvas.height + Math.random() * 0.4 * canvas.height;
            for (let i = 0; i < 50; i++) {
                const angle = (Math.PI * 2 * i) / 50 + (Math.random() - 0.5) * 0.4;
                const speed = 2 + Math.random() * 5;
                particles.push({
                    x: cx, y: cy,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed - 1,
                    color: colors[Math.floor(Math.random() * colors.length)],
                    life: 1,
                    size: 1.5 + Math.random() * 3,
                });
            }
            // Add sparkle trail particles
            for (let i = 0; i < 20; i++) {
                particles.push({
                    x: cx + (Math.random() - 0.5) * 60,
                    y: cy + (Math.random() - 0.5) * 60,
                    vx: (Math.random() - 0.5) * 2,
                    vy: (Math.random() - 0.5) * 2,
                    color: "#ffd700",
                    life: 0.8 + Math.random() * 0.2,
                    size: 1 + Math.random() * 1.5,
                    sparkle: true,
                });
            }
        }, burst * 350);
    }

    let frame;
    function animate() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.04;
            p.life -= p.sparkle ? 0.02 : 0.012;
            if (p.life <= 0) { particles.splice(i, 1); continue; }
            ctx.globalAlpha = p.life;
            ctx.fillStyle = p.color;
            if (p.sparkle && Math.random() > 0.5) {
                // Twinkle effect
                ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
            } else {
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1;
        if (particles.length > 0) {
            frame = requestAnimationFrame(animate);
        } else {
            canvas.remove();
        }
    }
    frame = requestAnimationFrame(animate);
    setTimeout(() => { canvas.remove(); if (frame) cancelAnimationFrame(frame); }, 4500);
}

// ── Round / Match modals ─────────────────────────────────────────────
function showRoundModal() {
    const r = gameState.round_result;
    if (!r) return;
    const names = gameState.player_names || {};
    const isMatchOver = gameState.phase === "match_over";

    let title, body;
    if (r.method === "wall") {
        title = "Draw!";
        body = "Stock exhausted — no one scores.";
    } else if (r.method === "forfeit") {
        title = "Forfeit";
        body = `${names[r.winner_player_id] || "Opponent"} wins by forfeit.`;
    } else {
        const winnerName = names[r.winner_player_id] || r.winner_player_id;
        const isMe = r.winner_player_id === playerId;
        if (r.method === "big_gin") {
            title = isMe ? "You got BIG GIN!" : `${winnerName} got BIG GIN!`;
        } else if (r.method === "gin") {
            title = isMe ? "You got GIN!" : `${winnerName} got GIN!`;
        } else if (r.method === "undercut") {
            title = isMe ? "You undercut!" : `${winnerName} undercut!`;
        } else {
            title = isMe ? "You knocked and won!" : `${winnerName} knocked and won!`;
        }
        const dw = r.deadwood_totals || {};
        body = Object.entries(dw).map(([pid, val]) =>
            `${names[pid] || pid}: ${val} deadwood`
        ).join("<br>");
        body += `<br><strong>+${r.score_delta} points</strong>`;
    }

    if (isMatchOver) {
        const scores = r.new_match_scores || {};
        title = (r.winner_player_id === playerId) ? "You win the match!" : `${names[r.winner_player_id]} wins!`;
        body += `<div class="score-summary">`;
        for (const [pid, s] of Object.entries(scores)) {
            body += `<div>${names[pid] || pid}: <strong>${s}</strong></div>`;
        }
        body += `</div>`;
    }

    let buttons;
    if (isMatchOver) {
        buttons = `<button class="btn btn-primary" onclick="doNewGame()">Back to Home</button>`;
    } else {
        buttons = `<button class="btn btn-primary" onclick="doNextRound()">Next Round</button>`;
    }

    modalContent.innerHTML = `
        <h2>${title}</h2>
        <p>${body}</p>
        <div class="btn-group">${buttons}</div>`;
    showModal();
}

function showMatchEndModal(payload) {
    modalContent.innerHTML = `
        <h2>${payload.reason === "forfeit" ? "Opponent Forfeited" : "Match Over"}</h2>
        <p>${payload.message}</p>
        <div class="btn-group">
            <button class="btn btn-primary" onclick="doNewGame()">Back to Home</button>
        </div>`;
    showModal();
}

// ── Banner / Modal helpers ───────────────────────────────────────────
function showBanner(text, type) {
    banner.textContent = text;
    banner.className = `banner active ${type}`;
}
function hideBanner() { banner.className = "banner"; }
function showModal() { modalOverlay.classList.add("active"); }
function hideModal() { modalOverlay.classList.remove("active"); }

// ── Session restore ──────────────────────────────────────────────────
function tryRestore() {
    const token = localStorage.getItem("gin_session");
    const code = localStorage.getItem("gin_lobby");
    if (token && code) {
        sessionToken = token;
        lobbyCode = code;
        myName = localStorage.getItem("gin_name") || "Player";
        showScreen(lobbyScreen);
        connectWS();
        return true;
    }
    return false;
}

// ── Help panel ───────────────────────────────────────────────────────
function initHelp() {
    const toggle = document.getElementById("help-toggle");
    const panel = document.getElementById("help-panel");
    const close = document.getElementById("help-close");
    toggle.onclick = () => panel.classList.toggle("open");
    close.onclick = () => panel.classList.remove("open");
}

// ── Krusherdom Hint System ───────────────────────────────────────────
function updateHintVisibility() {
    const hintToggle = document.getElementById("hint-toggle");
    if (!hintToggle) return;
    if (myName === "Krusherdom" && gameScreen.classList.contains("active")) {
        hintToggle.style.display = "flex";
    } else {
        hintToggle.style.display = "none";
    }
}

async function fetchHint() {
    const panel = document.getElementById("hint-panel");
    const body = document.getElementById("hint-body");
    if (!panel || !body) return;

    panel.classList.add("open");
    body.innerHTML = '<p style="color:var(--text-dim);">Analyzing...</p>';

    try {
        const hint = await api("GET", `/hint?token=${encodeURIComponent(sessionToken)}`);
        let html = "";

        // Main suggestion
        if (hint.text) {
            html += '<div class="hint-suggestion">';
            const lines = hint.text.split("\n");
            for (const line of lines) {
                if (line.startsWith("  ")) {
                    html += `<div class="hint-detail">${escHtml(line)}</div>`;
                } else if (line === "") {
                    html += "<br>";
                } else if (line.includes("Melds found:") || line.includes("Deadwood cards:") || line.includes("Deadwood:")) {
                    html += `<div class="hint-heading">${escHtml(line)}</div>`;
                } else if (line.includes("GIN") || line.includes("KNOCK") || line.includes("Take")) {
                    html += `<div class="hint-action">${escHtml(line)}</div>`;
                } else {
                    html += `<div class="hint-line">${escHtml(line)}</div>`;
                }
            }
            html += "</div>";
        }

        body.innerHTML = html || '<p style="color:var(--text-dim);">No advice available right now.</p>';
    } catch (e) {
        body.innerHTML = `<p style="color:var(--danger);">${e.message}</p>`;
    }
}

function escHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function initHint() {
    const toggle = document.getElementById("hint-toggle");
    const panel = document.getElementById("hint-panel");
    const close = document.getElementById("hint-close");
    if (!toggle || !panel || !close) return;
    toggle.onclick = () => {
        if (panel.classList.contains("open")) {
            panel.classList.remove("open");
        } else {
            fetchHint();
        }
    };
    close.onclick = () => panel.classList.remove("open");
}

// ── In-game Settings panel ───────────────────────────────────────────
const BOARD_THEMES = [
    { name: "Green",    key: "green",    color: "#1a6b3c" },
    { name: "Navy",     key: "navy",     color: "#1a3b6b" },
    { name: "Burgundy", key: "burgundy", color: "#6b1a2a" },
    { name: "Purple",   key: "purple",   color: "#3b1a6b" },
    { name: "Dark",     key: "dark",     color: "#2a2a2a" },
];

let currentTheme = "green";
let currentCardSize = 70;

function initGameSettings() {
    const toggle = document.getElementById("game-settings-toggle");
    const panel = document.getElementById("game-settings-panel");
    const close = document.getElementById("game-settings-close");
    if (!toggle || !panel || !close) return;

    toggle.onclick = () => {
        // Close help panel if open
        const helpPanel = document.getElementById("help-panel");
        if (helpPanel) helpPanel.classList.remove("open");
        panel.classList.toggle("open");
        if (panel.classList.contains("open")) renderGameSettings();
    };
    close.onclick = () => panel.classList.remove("open");

    // Card size slider
    const slider = document.getElementById("card-size-slider");
    if (slider) {
        slider.oninput = (e) => {
            currentCardSize = parseInt(e.target.value);
            document.documentElement.style.setProperty("--card-w", currentCardSize + "px");
            document.documentElement.style.setProperty("--card-h", Math.round(currentCardSize * 100 / 70) + "px");
        };
    }

    // Club Radio
    const radioToggle = document.getElementById("club-radio-toggle");
    if (radioToggle) {
        radioToggle.onchange = () => {
            if (radioToggle.checked) {
                chiptunePlayer.start();
                updateRadioUI();
            } else {
                chiptunePlayer.stop();
                updateRadioUI();
            }
        };
    }

    // Meld display toggles
    const meldToggle = document.getElementById("show-meld-toggle");
    if (meldToggle) {
        meldToggle.onchange = () => {
            showMeldGroups = meldToggle.checked;
            if (gameState) renderPlayerHand();
        };
    }
    const preserveToggle = document.getElementById("preserve-meld-toggle");
    if (preserveToggle) {
        preserveToggle.onchange = () => {
            preserveMeldOrder = preserveToggle.checked;
            if (gameState) renderPlayerHand();
        };
    }
}

function renderGameSettings() {
    // Theme swatches
    const themeContainer = document.getElementById("theme-options");
    if (themeContainer) {
        themeContainer.innerHTML = BOARD_THEMES.map((t) => {
            const sel = t.key === currentTheme ? "selected" : "";
            return `<div class="theme-swatch ${sel}" style="background:radial-gradient(ellipse at center, ${t.color} 0%, ${darkenColor(t.color)} 100%);"
                         onclick="pickTheme('${t.key}')" title="${t.name}"></div>`;
        }).join("");
    }

    // Card back swatches (in-game)
    const backContainer = document.getElementById("ingame-card-backs");
    if (backContainer) {
        backContainer.innerHTML = CARD_BACK_OPTIONS.map((opt) => {
            const sel = opt.id === selectedCardBackColor ? "selected" : "";
            const cls = cardBackClass(opt.id);
            const style = cardBackStyle(opt.id);
            return `<div class="color-swatch ${sel} ${cls}" style="${style}"
                         onclick="pickIngameCardBack('${opt.id}')" title="${opt.name}"></div>`;
        }).join("");
    }

    // Meld toggles
    const meldToggle = document.getElementById("show-meld-toggle");
    if (meldToggle) meldToggle.checked = showMeldGroups;
    const preserveToggle = document.getElementById("preserve-meld-toggle");
    if (preserveToggle) preserveToggle.checked = preserveMeldOrder;
}

window.pickTheme = (key) => {
    currentTheme = key;
    document.body.setAttribute("data-theme", key);
    renderGameSettings();
};

window.pickIngameCardBack = (color) => {
    selectedCardBackColor = color;
    if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: "update_settings", payload: { card_back_color: color } }));
    }
    renderGameSettings();
    if (gameState) renderGame();
};

// ── Club Radio (Web Audio API chiptune) ──────────────────────────────
const TRACK_NAMES = ["Lobby Lounge", "Card Shuffle", "High Stakes"];

function updateRadioUI() {
    const status = document.getElementById("radio-status");
    const skip = document.getElementById("radio-skip");
    const trackName = document.getElementById("radio-track-name");
    if (chiptunePlayer.playing) {
        const name = TRACK_NAMES[chiptunePlayer.currentTrack] || "???";
        if (status) status.textContent = "Playing";
        if (skip) skip.style.display = "inline-block";
        if (trackName) trackName.textContent = name;
    } else {
        if (status) status.textContent = "Off";
        if (skip) skip.style.display = "none";
        if (trackName) trackName.textContent = "";
    }
}

window.skipTrack = () => {
    if (!chiptunePlayer.playing) return;
    chiptunePlayer.skip();
    updateRadioUI();
};

const chiptunePlayer = {
    ctx: null,
    playing: false,
    currentTrack: -1,
    loopTimeout: null,
    gainNode: null,
    _activeOscs: [],

    start() {
        if (!this.ctx) {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
            this.gainNode = this.ctx.createGain();
            this.gainNode.gain.value = 0.07;
            this.gainNode.connect(this.ctx.destination);
        }
        if (this.ctx.state === "suspended") this.ctx.resume();
        this.playing = true;
        this.currentTrack = Math.floor(Math.random() * 3);
        this._playLoop();
    },

    stop() {
        this.playing = false;
        if (this.loopTimeout) { clearTimeout(this.loopTimeout); this.loopTimeout = null; }
        this._stopAllOscs();
    },

    skip() {
        if (this.loopTimeout) { clearTimeout(this.loopTimeout); this.loopTimeout = null; }
        this._stopAllOscs();
        this.currentTrack = (this.currentTrack + 1) % 3;
        if (this.playing) this._playLoop();
    },

    _stopAllOscs() {
        for (const osc of this._activeOscs) { try { osc.stop(); } catch (e) { /* already stopped */ } }
        this._activeOscs = [];
    },

    _playNote(freq, startTime, duration) {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = "square";
        osc.frequency.value = freq;
        env.gain.setValueAtTime(0.12, startTime);
        env.gain.exponentialRampToValueAtTime(0.001, startTime + duration * 0.95);
        osc.connect(env);
        env.connect(this.gainNode);
        osc.start(startTime);
        osc.stop(startTime + duration);
        this._activeOscs.push(osc);
        osc.onended = () => {
            const idx = this._activeOscs.indexOf(osc);
            if (idx !== -1) this._activeOscs.splice(idx, 1);
        };
    },

    _playLoop() {
        if (!this.playing) return;
        const tracks = [this._track1(), this._track2(), this._track3()];
        const { notes, bpm } = tracks[this.currentTrack];
        const beat = 60 / bpm;
        let t = this.ctx.currentTime + 0.05;

        for (const [freq, beats] of notes) {
            if (freq > 0) this._playNote(freq, t, beats * beat * 0.85);
            t += beats * beat;
        }

        const totalMs = (t - this.ctx.currentTime) * 1000;
        // Auto-advance to next track when this one finishes
        this.loopTimeout = setTimeout(() => {
            this.currentTrack = (this.currentTrack + 1) % 3;
            updateRadioUI();
            this._playLoop();
        }, totalMs);
    },

    _track1() {
        // "Lobby Lounge" — mellow C major
        const C4=262,D4=294,E4=330,F4=349,G4=392,A4=440,C5=523;
        return { bpm: 105, notes: [
            [C4,1],[E4,1],[G4,1],[C5,1],[A4,1],[G4,1],[E4,1],[C4,1],
            [F4,1],[A4,1],[C5,1],[A4,1],[G4,1],[E4,1],[D4,1],[C4,1],
            [D4,1],[F4,1],[A4,1],[G4,1],[E4,1],[G4,1],[C5,2],
            [A4,1],[G4,1],[F4,1],[E4,1],[D4,1],[C4,1],[C4,2],
        ]};
    },

    _track2() {
        // "Card Shuffle" — jazzy swing
        const C4=262,Eb4=311,E4=330,G4=392,A4=440,Bb4=466,C5=523,D5=587;
        return { bpm: 130, notes: [
            [C4,.5],[Eb4,.5],[G4,1],[Bb4,.5],[A4,.5],[G4,1],[Eb4,.5],[C4,.5],[D5,1],
            [C5,.5],[Bb4,.5],[A4,1],[G4,.5],[Eb4,.5],[C4,1],[E4,.5],[G4,.5],[C5,1],
            [Bb4,.5],[A4,.5],[G4,1],[Eb4,.5],[G4,.5],[Bb4,1],[C5,.5],[Bb4,.5],[A4,1],
            [G4,1],[Eb4,.5],[C4,.5],[C4,1],[0,1],
        ]};
    },

    _track3() {
        // "High Stakes" — energetic
        const E4=330,G4=392,A4=440,B4=494,C5=523,D5=587,E5=659,G5=784;
        return { bpm: 170, notes: [
            [E4,.5],[G4,.5],[A4,.5],[B4,.5],[C5,1],[B4,.5],[A4,.5],
            [G4,.5],[A4,.5],[B4,.5],[C5,.5],[D5,1],[C5,.5],[B4,.5],
            [E5,1],[D5,.5],[C5,.5],[B4,.5],[A4,.5],[G4,.5],[E4,.5],
            [G4,.5],[B4,.5],[D5,.5],[G5,.5],[E5,1],[D5,.5],[C5,.5],
            [B4,1],[A4,.5],[G4,.5],[E4,1],[0,1],
        ]};
    },
};

// ── Init ─────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
    initHome();
    initHelp();
    initHint();
    initGameSettings();
    if (!tryRestore()) {
        showScreen(homeScreen);
    }
});
