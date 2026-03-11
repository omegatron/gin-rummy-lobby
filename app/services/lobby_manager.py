import random
import string
import time

from app.models.lobby import Lobby
from app.models.player import Player
from app.services.gin_engine import create_game_state
from app import config


class LobbyManager:
    def __init__(self):
        self.lobbies: dict[str, Lobby] = {}          # lobby_id -> Lobby
        self._code_map: dict[str, str] = {}          # join_code -> lobby_id
        self.players: dict[str, Player] = {}          # player_id -> Player
        self._token_map: dict[str, str] = {}          # session_token -> player_id

    # ── lobby CRUD ───────────────────────────────────────────────────

    def create_lobby(self, display_name: str) -> tuple[Lobby, Player]:
        player = Player(display_name=display_name)
        lobby = Lobby()
        lobby.join_code = self._generate_code()
        player.lobby_id = lobby.lobby_id
        player.seat_index = 0
        lobby.players.append(player)

        self.lobbies[lobby.lobby_id] = lobby
        self._code_map[lobby.join_code] = lobby.lobby_id
        self.players[player.player_id] = player
        self._token_map[player.session_token] = player.player_id
        return lobby, player

    def join_lobby(self, join_code: str, display_name: str) -> tuple[Lobby, Player] | tuple[None, str]:
        lid = self._code_map.get(join_code.upper())
        if not lid or lid not in self.lobbies:
            return None, "Invalid lobby code."
        lobby = self.lobbies[lid]
        if not lobby.is_joinable:
            return None, "Lobby is not joinable."

        player = Player(display_name=display_name)
        player.lobby_id = lobby.lobby_id
        player.seat_index = 1
        lobby.players.append(player)
        lobby.status = "full"
        lobby.last_activity_at = time.time()

        self.players[player.player_id] = player
        self._token_map[player.session_token] = player.player_id
        return lobby, player

    def leave_lobby(self, player_id: str) -> Lobby | None:
        player = self.players.get(player_id)
        if not player or not player.lobby_id:
            return None
        lobby = self.lobbies.get(player.lobby_id)
        if not lobby:
            return None

        lobby.players = [p for p in lobby.players if p.player_id != player_id]
        player.lobby_id = None

        if not lobby.players:
            self._cleanup_lobby(lobby)
        else:
            if lobby.status in ("in_progress", "reconnect_pending"):
                lobby.status = "finished"
            else:
                lobby.status = "open"
                # Re-seat remaining player
                lobby.players[0].seat_index = 0
            lobby.last_activity_at = time.time()
        return lobby

    def start_game(self, lobby_id: str) -> bool:
        lobby = self.lobbies.get(lobby_id)
        if not lobby or len(lobby.players) != 2:
            return False
        lobby.status = "in_progress"
        pids = [p.player_id for p in lobby.players]
        lobby.game_state = create_game_state(pids)
        lobby.last_activity_at = time.time()
        return True

    def list_joinable(self) -> list[dict]:
        return [
            l.to_dict() for l in self.lobbies.values() if l.is_joinable
        ]

    def get_lobby_by_code(self, code: str) -> Lobby | None:
        lid = self._code_map.get(code.upper())
        return self.lobbies.get(lid) if lid else None

    def get_lobby(self, lobby_id: str) -> Lobby | None:
        return self.lobbies.get(lobby_id)

    def player_by_token(self, token: str) -> Player | None:
        pid = self._token_map.get(token)
        return self.players.get(pid) if pid else None

    def forfeit(self, lobby: Lobby, disconnected_pid: str) -> None:
        gs = lobby.game_state
        if gs and gs.phase not in ("match_over",):
            winner = [p for p in gs.player_ids if p != disconnected_pid]
            if winner:
                gs.phase = "match_over"
                from app.models.game_state import RoundResult
                gs.round_result = RoundResult(
                    winner_player_id=winner[0],
                    method="forfeit",
                    score_delta=0,
                    new_match_scores=dict(gs.match_scores),
                )
                gs.action_log.append(f"{disconnected_pid} forfeited")
        lobby.status = "finished"

    # ── internals ────────────────────────────────────────────────────

    def _generate_code(self) -> str:
        while True:
            code = "".join(random.choices(string.ascii_uppercase + string.digits, k=config.LOBBY_CODE_LENGTH))
            if code not in self._code_map:
                return code

    def _cleanup_lobby(self, lobby: Lobby) -> None:
        self._code_map.pop(lobby.join_code, None)
        self.lobbies.pop(lobby.lobby_id, None)
