from dataclasses import dataclass, field
import time
import uuid


@dataclass
class Player:
    display_name: str
    player_id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    session_token: str = field(default_factory=lambda: uuid.uuid4().hex)
    lobby_id: str | None = None
    seat_index: int = -1
    connected: bool = True
    last_seen_at: float = field(default_factory=time.time)
    reconnect_deadline: float | None = None
    ws: object = field(default=None, repr=False)

    def to_dict(self, private: bool = False) -> dict:
        d = {
            "player_id": self.player_id,
            "display_name": self.display_name,
            "seat_index": self.seat_index,
            "connected": self.connected,
        }
        if private:
            d["session_token"] = self.session_token
        return d
