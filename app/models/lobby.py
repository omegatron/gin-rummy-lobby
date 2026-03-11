from dataclasses import dataclass, field
import time
import uuid

from app.models.player import Player


@dataclass
class Lobby:
    lobby_id: str = field(default_factory=lambda: uuid.uuid4().hex[:10])
    join_code: str = ""
    status: str = "open"          # open | full | in_progress | reconnect_pending | finished
    created_at: float = field(default_factory=time.time)
    last_activity_at: float = field(default_factory=time.time)
    players: list[Player] = field(default_factory=list)
    game_state: object = field(default=None, repr=False)
    ready_players: set = field(default_factory=set)
    card_back_colors: dict = field(default_factory=dict)   # player_id -> color hex

    @property
    def is_joinable(self) -> bool:
        return self.status == "open" and len(self.players) < 2

    def player_by_id(self, player_id: str) -> Player | None:
        for p in self.players:
            if p.player_id == player_id:
                return p
        return None

    def player_by_token(self, token: str) -> Player | None:
        for p in self.players:
            if p.session_token == token:
                return p
        return None

    def to_dict(self, include_players: bool = True) -> dict:
        d = {
            "lobby_id": self.lobby_id,
            "join_code": self.join_code,
            "status": self.status,
            "player_count": len(self.players),
        }
        if include_players:
            d["players"] = [p.to_dict() for p in self.players]
        return d
