from dataclasses import dataclass, field

from app.models.card import Card


@dataclass
class RoundResult:
    winner_player_id: str
    method: str                    # knock | gin | undercut | forfeit
    deadwood_totals: dict = field(default_factory=dict)   # player_id -> int
    score_delta: int = 0
    new_match_scores: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "winner_player_id": self.winner_player_id,
            "method": self.method,
            "deadwood_totals": self.deadwood_totals,
            "score_delta": self.score_delta,
            "new_match_scores": self.new_match_scores,
        }


@dataclass
class GameState:
    player_ids: list[str] = field(default_factory=list)
    dealer_index: int = 0
    current_turn_index: int = 0
    stock_pile: list[Card] = field(default_factory=list)
    discard_pile: list[Card] = field(default_factory=list)
    hands: dict = field(default_factory=dict)        # player_id -> list[Card]
    round_number: int = 1
    match_scores: dict = field(default_factory=dict) # player_id -> int
    phase: str = "draw"            # first_draw | draw | discard | round_over | match_over
    has_drawn: bool = False
    first_turn_passes: int = 0
    drawn_from_discard_id: str | None = None
    round_result: RoundResult | None = None
    action_log: list[str] = field(default_factory=list)

    @property
    def current_player_id(self) -> str:
        return self.player_ids[self.current_turn_index]

    @property
    def opponent_id(self) -> str:
        return self.player_ids[1 - self.current_turn_index]

    def player_hand(self, pid: str) -> list[Card]:
        return self.hands.get(pid, [])

    def to_dict_for_player(self, pid: str) -> dict:
        opp = [p for p in self.player_ids if p != pid]
        opp_id = opp[0] if opp else None
        return {
            "round_number": self.round_number,
            "match_scores": self.match_scores,
            "phase": self.phase,
            "current_turn": self.current_player_id,
            "is_my_turn": self.current_player_id == pid,
            "has_drawn": self.has_drawn if self.current_player_id == pid else None,
            "hand": [c.to_dict() for c in self.hands.get(pid, [])],
            "hand_count": len(self.hands.get(pid, [])),
            "opponent_hand_count": len(self.hands.get(opp_id, [])) if opp_id else 0,
            "discard_top": self.discard_pile[-1].to_dict() if self.discard_pile else None,
            "stock_count": len(self.stock_pile),
            "action_log": self.action_log[-15:],
            "round_result": self.round_result.to_dict() if self.round_result else None,
        }
