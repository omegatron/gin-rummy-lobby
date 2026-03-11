"""Pure Gin Rummy rules engine — no WebSocket or UI dependencies."""

from itertools import combinations
from app.models.card import Card, shuffled_deck, RANK_ORDER, SUITS, RANKS, SUIT_SYMBOLS
from app.models.game_state import GameState, RoundResult
from app import config


def deal_round(gs: GameState) -> None:
    deck = shuffled_deck()
    p1, p2 = gs.player_ids
    gs.hands[p1] = sorted(deck[:10], key=_sort_key)
    gs.hands[p2] = sorted(deck[10:20], key=_sort_key)
    gs.discard_pile = [deck[20]]
    gs.stock_pile = deck[21:]
    gs.has_drawn = False
    gs.phase = "first_draw"
    gs.first_turn_passes = 0
    gs.drawn_from_discard_id = None
    gs.round_result = None
    # non-dealer goes first
    gs.current_turn_index = 1 - gs.dealer_index
    gs.action_log.append(f"--- Round {gs.round_number} ---")


def pass_upcard(gs: GameState, player_id: str) -> str | None:
    """During first_draw, player declines the face-up discard card."""
    if gs.phase != "first_draw":
        return "Can only pass during the initial draw."
    if gs.current_player_id != player_id:
        return "Not your turn."
    gs.first_turn_passes += 1
    gs.action_log.append(f"{player_id} passed on the upcard")
    if gs.first_turn_passes >= 2:
        # Both passed — non-dealer draws normally
        gs.current_turn_index = 1 - gs.dealer_index
        gs.phase = "draw"
    else:
        # Give the other player a chance at the upcard
        gs.current_turn_index = 1 - gs.current_turn_index
    return None


def draw_stock(gs: GameState, player_id: str) -> str | None:
    if gs.phase == "first_draw":
        return "You must take the upcard or pass during the first draw."
    err = _validate_turn(gs, player_id, "draw")
    if err:
        return err
    if not gs.stock_pile:
        return "Stock pile is empty."
    card = gs.stock_pile.pop()
    gs.hands[player_id].append(card)
    gs.hands[player_id].sort(key=_sort_key)
    gs.has_drawn = True
    gs.drawn_from_discard_id = None
    gs.phase = "discard"
    gs.action_log.append(f"{player_id} drew from stock")
    return None


def draw_discard(gs: GameState, player_id: str) -> str | None:
    # Allow during first_draw (taking the upcard)
    if gs.phase == "first_draw":
        if gs.current_player_id != player_id:
            return "Not your turn."
    else:
        err = _validate_turn(gs, player_id, "draw")
        if err:
            return err
    if not gs.discard_pile:
        return "Discard pile is empty."
    card = gs.discard_pile.pop()
    gs.hands[player_id].append(card)
    gs.hands[player_id].sort(key=_sort_key)
    gs.has_drawn = True
    gs.drawn_from_discard_id = card.card_id
    gs.phase = "discard"
    gs.action_log.append(f"{player_id} drew from discard")
    return None


def discard_card(gs: GameState, player_id: str, card_id: str) -> str | None:
    err = _validate_turn(gs, player_id, "discard")
    if err:
        return err
    if card_id == gs.drawn_from_discard_id:
        return "Cannot discard the card you just drew from the discard pile."
    card = _find_card_in_hand(gs, player_id, card_id)
    if card is None:
        return f"Card {card_id} not in hand."
    gs.hands[player_id].remove(card)
    gs.discard_pile.append(card)
    gs.has_drawn = False
    gs.drawn_from_discard_id = None
    gs.action_log.append(f"{player_id} discarded {card.card_id}")
    gs.current_turn_index = 1 - gs.current_turn_index
    gs.phase = "draw"
    if len(gs.stock_pile) == 0:
        _resolve_wall(gs)
    return None


def knock(gs: GameState, player_id: str, card_id: str) -> str | None:
    """Player discards card_id and knocks. Must have drawn already."""
    err = _validate_turn(gs, player_id, "discard")
    if err:
        return err
    if card_id == gs.drawn_from_discard_id:
        return "Cannot discard the card you just drew from the discard pile."
    card = _find_card_in_hand(gs, player_id, card_id)
    if card is None:
        return f"Card {card_id} not in hand."
    test_hand = [c for c in gs.hands[player_id] if c != card]
    dw = deadwood_value(test_hand)
    if dw > config.MAX_DEADWOOD_TO_KNOCK:
        return f"Deadwood is {dw}, must be {config.MAX_DEADWOOD_TO_KNOCK} or less to knock."
    gs.hands[player_id].remove(card)
    gs.discard_pile.append(card)
    gs.action_log.append(f"{player_id} knocked (discarded {card.card_id})")
    _resolve_knock(gs, player_id)
    return None


def declare_gin(gs: GameState, player_id: str, card_id: str) -> str | None:
    """Player discards card_id and declares gin (0 deadwood)."""
    err = _validate_turn(gs, player_id, "discard")
    if err:
        return err
    if card_id == gs.drawn_from_discard_id:
        return "Cannot discard the card you just drew from the discard pile."
    card = _find_card_in_hand(gs, player_id, card_id)
    if card is None:
        return f"Card {card_id} not in hand."
    test_hand = [c for c in gs.hands[player_id] if c != card]
    dw = deadwood_value(test_hand)
    if dw != 0:
        return f"Deadwood is {dw}, must be 0 for gin."
    gs.hands[player_id].remove(card)
    gs.discard_pile.append(card)
    gs.action_log.append(f"{player_id} declared GIN! (discarded {card.card_id})")
    _resolve_gin(gs, player_id)
    return None


def big_gin(gs: GameState, player_id: str) -> str | None:
    """Player declares big gin — all 11 cards form melds, no discard needed."""
    err = _validate_turn(gs, player_id, "discard")
    if err:
        return err
    hand = gs.hands[player_id]
    if len(hand) != 11:
        return "Must have 11 cards to declare Big Gin."
    dw = deadwood_value(hand)
    if dw != 0:
        return f"Deadwood is {dw}, must be 0 for Big Gin."
    gs.action_log.append(f"{player_id} declared BIG GIN!")
    _resolve_big_gin(gs, player_id)
    return None


# ── Meld / deadwood calculation ──────────────────────────────────────


def best_melds(hand: list[Card]) -> tuple[list[list[Card]], list[Card]]:
    """Return (melds, deadwood) that minimize deadwood value."""
    all_sets = _find_all_sets(hand)
    all_runs = _find_all_runs(hand)
    all_groups = all_sets + all_runs
    best_dw = sum(c.value for c in hand)
    best_combo: list[list[Card]] = []
    for combo in _powerset(all_groups):
        used = set()
        valid = True
        for group in combo:
            for c in group:
                if c in used:
                    valid = False
                    break
            if not valid:
                break
            used.update(group)
        if not valid:
            continue
        remaining = [c for c in hand if c not in used]
        dw = sum(c.value for c in remaining)
        if dw < best_dw:
            best_dw = dw
            best_combo = list(combo)
    deadwood_cards = [c for c in hand if not any(c in g for g in best_combo)]
    return best_combo, deadwood_cards


def deadwood_value(hand: list[Card]) -> int:
    _, dw_cards = best_melds(hand)
    return sum(c.value for c in dw_cards)


# ── Hint generation ──────────────────────────────────────────────────


def generate_hint(hand: list[Card], discard_top: Card | None, phase: str, has_drawn: bool) -> dict:
    """Generate strategy advice for the current hand state."""
    melds, dw_cards = best_melds(hand)
    dw_value = sum(c.value for c in dw_cards)

    def fmt(c: Card) -> str:
        return f"{c.rank}{SUIT_SYMBOLS[c.suit]}"

    def fmt_group(group: list[Card]) -> str:
        return " ".join(fmt(c) for c in group)

    lines = []
    lines.append(f"Deadwood: {dw_value} points")

    if melds:
        lines.append("")
        lines.append("Melds found:")
        for group in melds:
            lines.append(f"  {fmt_group(group)}")

    if dw_cards:
        lines.append("")
        lines.append("Deadwood cards:")
        for c in sorted(dw_cards, key=lambda x: -x.value):
            lines.append(f"  {fmt(c)} ({c.value})")

    lines.append("")

    if phase in ("first_draw", "draw") and not has_drawn:
        # Advise on draw
        if discard_top:
            # Simulate taking the discard
            extended = hand + [discard_top]
            best_dw_take = float("inf")
            best_drop = None
            for c in extended:
                test = [x for x in extended if x != c]
                v = deadwood_value(test)
                if v < best_dw_take:
                    best_dw_take = v
                    best_drop = c
            if best_dw_take < dw_value:
                lines.append(f"Take the {fmt(discard_top)} from discard!")
                lines.append(f"  Deadwood drops: {dw_value} -> {best_dw_take}")
                if best_drop and best_drop != discard_top:
                    lines.append(f"  Then discard: {fmt(best_drop)}")
            else:
                lines.append(f"Pass on {fmt(discard_top)} — draw from stock.")
        else:
            lines.append("Draw from stock.")

    elif phase == "discard" and has_drawn:
        # Advise on discard (11 cards in hand)
        best_card = None
        best_dw_after = float("inf")
        for c in hand:
            test = [x for x in hand if x != c]
            v = deadwood_value(test)
            if v < best_dw_after:
                best_dw_after = v
                best_card = c
        if best_card:
            lines.append(f"Discard: {fmt(best_card)}")
            lines.append(f"  Deadwood after: {best_dw_after}")
            if best_dw_after == 0:
                lines.append("  Declare GIN!")
            elif best_dw_after <= config.MAX_DEADWOOD_TO_KNOCK:
                lines.append(f"  You can KNOCK! (deadwood {best_dw_after})")

    return {
        "melds": [[c.to_dict() for c in m] for m in melds],
        "deadwood": [c.to_dict() for c in dw_cards],
        "deadwood_value": dw_value,
        "text": "\n".join(lines),
    }


# ── Internal helpers ─────────────────────────────────────────────────


def _sort_key(c: Card) -> tuple:
    return (SUITS.index(c.suit), RANK_ORDER[c.rank])


def _validate_turn(gs: GameState, player_id: str, expected_phase: str) -> str | None:
    if gs.phase in ("round_over", "match_over"):
        return "Round/match is over."
    if gs.current_player_id != player_id:
        return "Not your turn."
    if expected_phase == "draw":
        if gs.has_drawn:
            return "Already drawn this turn."
        if gs.phase not in ("draw",):
            return "Not in draw phase."
    if expected_phase == "discard" and not gs.has_drawn:
        return "Must draw before discarding."
    return None


def _find_card_in_hand(gs: GameState, player_id: str, card_id: str) -> Card | None:
    for c in gs.hands[player_id]:
        if c.card_id == card_id:
            return c
    return None


def _resolve_knock(gs: GameState, knocker_id: str) -> None:
    opp_id = [p for p in gs.player_ids if p != knocker_id][0]
    knocker_dw = deadwood_value(gs.hands[knocker_id])
    opp_dw = deadwood_value(gs.hands[opp_id])

    if opp_dw <= knocker_dw:
        winner = opp_id
        delta = knocker_dw - opp_dw + config.UNDERCUT_BONUS
        method = "undercut"
        gs.action_log.append(f"Undercut! {opp_id} wins the round")
    else:
        winner = knocker_id
        delta = opp_dw - knocker_dw + config.KNOCK_BONUS
        method = "knock"
        gs.action_log.append(f"{knocker_id} wins the round by knock")

    _finish_round(gs, winner, method, delta, {knocker_id: knocker_dw, opp_id: opp_dw})


def _resolve_gin(gs: GameState, gin_player: str) -> None:
    opp_id = [p for p in gs.player_ids if p != gin_player][0]
    opp_dw = deadwood_value(gs.hands[opp_id])
    delta = opp_dw + config.GIN_BONUS
    gs.action_log.append(f"{gin_player} wins the round by GIN!")
    _finish_round(gs, gin_player, "gin", delta, {gin_player: 0, opp_id: opp_dw})


def _resolve_big_gin(gs: GameState, gin_player: str) -> None:
    opp_id = [p for p in gs.player_ids if p != gin_player][0]
    opp_dw = deadwood_value(gs.hands[opp_id])
    delta = opp_dw + config.BIG_GIN_BONUS
    gs.action_log.append(f"{gin_player} wins the round by BIG GIN!")
    _finish_round(gs, gin_player, "big_gin", delta, {gin_player: 0, opp_id: opp_dw})


def _resolve_wall(gs: GameState) -> None:
    gs.phase = "round_over"
    gs.round_result = RoundResult(
        winner_player_id="",
        method="wall",
        deadwood_totals={pid: deadwood_value(gs.hands[pid]) for pid in gs.player_ids},
        score_delta=0,
        new_match_scores=dict(gs.match_scores),
    )
    gs.action_log.append("Stock exhausted — round is a draw")


def _finish_round(gs: GameState, winner: str, method: str, delta: int, dw_totals: dict) -> None:
    gs.match_scores[winner] = gs.match_scores.get(winner, 0) + delta
    gs.round_result = RoundResult(
        winner_player_id=winner,
        method=method,
        deadwood_totals=dw_totals,
        score_delta=delta,
        new_match_scores=dict(gs.match_scores),
    )
    if gs.match_scores[winner] >= config.MATCH_TARGET_SCORE:
        gs.phase = "match_over"
        gs.action_log.append(f"{winner} wins the match!")
    else:
        gs.phase = "round_over"


def start_new_round(gs: GameState) -> None:
    gs.round_number += 1
    gs.dealer_index = 1 - gs.dealer_index
    deal_round(gs)


def create_game_state(player_ids: list[str]) -> GameState:
    gs = GameState(
        player_ids=list(player_ids),
        match_scores={pid: 0 for pid in player_ids},
    )
    deal_round(gs)
    return gs


# ── Meld finding helpers ─────────────────────────────────────────────


def _find_all_sets(hand: list[Card]) -> list[list[Card]]:
    from collections import defaultdict
    by_rank: dict[str, list[Card]] = defaultdict(list)
    for c in hand:
        by_rank[c.rank].append(c)
    groups = []
    for rank, cards in by_rank.items():
        if len(cards) >= 3:
            for combo in combinations(cards, 3):
                groups.append(list(combo))
            if len(cards) == 4:
                groups.append(list(cards))
    return groups


def _find_all_runs(hand: list[Card]) -> list[list[Card]]:
    from collections import defaultdict
    by_suit: dict[str, list[Card]] = defaultdict(list)
    for c in hand:
        by_suit[c.suit].append(c)
    runs = []
    for suit, cards in by_suit.items():
        sorted_cards = sorted(cards, key=lambda c: RANK_ORDER[c.rank])
        for start in range(len(sorted_cards)):
            run = [sorted_cards[start]]
            for j in range(start + 1, len(sorted_cards)):
                if RANK_ORDER[sorted_cards[j].rank] == RANK_ORDER[run[-1].rank] + 1:
                    run.append(sorted_cards[j])
                else:
                    break
            if len(run) >= 3:
                for length in range(3, len(run) + 1):
                    for offset in range(len(run) - length + 1):
                        runs.append(run[offset:offset + length])
    return runs


def _powerset(items: list) -> list[list]:
    if not items:
        return [[]]
    result = [[]]
    for item in items:
        result += [existing + [item] for existing in result]
    return result
