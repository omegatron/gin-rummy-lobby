import asyncio
import time
from fastapi import WebSocket

from app.models.player import Player
from app import config


class ConnectionManager:
    def __init__(self):
        self._connections: dict[str, WebSocket] = {}   # player_id -> ws
        self._disconnect_tasks: dict[str, asyncio.Task] = {}

    async def connect(self, player: Player, ws: WebSocket) -> None:
        self._connections[player.player_id] = ws
        player.ws = ws
        player.connected = True
        player.last_seen_at = time.time()
        player.reconnect_deadline = None
        # Cancel pending disconnect task if exists
        task = self._disconnect_tasks.pop(player.player_id, None)
        if task:
            task.cancel()

    def disconnect(self, player: Player) -> None:
        self._connections.pop(player.player_id, None)
        player.ws = None
        player.connected = False
        player.last_seen_at = time.time()
        player.reconnect_deadline = time.time() + config.RECONNECT_TIMEOUT

    def get_ws(self, player_id: str) -> WebSocket | None:
        return self._connections.get(player_id)

    def is_connected(self, player_id: str) -> bool:
        return player_id in self._connections

    async def send_json(self, player_id: str, data: dict) -> bool:
        ws = self._connections.get(player_id)
        if ws:
            try:
                await ws.send_json(data)
                return True
            except Exception:
                return False
        return False

    async def broadcast_to_lobby(self, player_ids: list[str], data: dict) -> None:
        for pid in player_ids:
            await self.send_json(pid, data)

    async def send_state_to_lobby(self, lobby) -> None:
        """Send personalized game state to each player in the lobby."""
        if not lobby.game_state:
            return
        from app.services.gin_engine import deadwood_value, best_melds
        from app import config as cfg
        gs = lobby.game_state
        for player in lobby.players:
            state = gs.to_dict_for_player(player.player_id)
            name_map = {p.player_id: p.display_name for p in lobby.players}
            state["player_names"] = name_map
            # Include player's own deadwood and meld info (private)
            hand = gs.hands.get(player.player_id, [])
            melds, dw_cards = best_melds(hand)
            state["my_deadwood"] = sum(c.value for c in dw_cards)
            # Map each card_id to its meld group index (0, 1, 2...) or null if deadwood
            meld_map = {}
            for idx, group in enumerate(melds):
                for c in group:
                    meld_map[c.card_id] = idx
            state["meld_groups"] = meld_map
            # Drawn-from-discard tracking (for red X indicator)
            state["drawn_from_discard_id"] = gs.drawn_from_discard_id
            # Card back colors
            state["card_back_colors"] = lobby.card_back_colors
            # Compute knock/gin/big-gin eligibility during discard phase
            knock_cards = []
            gin_cards = []
            can_big_gin = False
            if gs.phase == "discard" and gs.current_player_id == player.player_id:
                if len(hand) == 11 and deadwood_value(hand) == 0:
                    can_big_gin = True
                for c in hand:
                    if c.card_id == gs.drawn_from_discard_id:
                        continue
                    test = [x for x in hand if x != c]
                    dw = deadwood_value(test)
                    if dw == 0:
                        gin_cards.append(c.card_id)
                    if dw <= cfg.MAX_DEADWOOD_TO_KNOCK:
                        knock_cards.append(c.card_id)
            state["knock_cards"] = knock_cards
            state["gin_cards"] = gin_cards
            state["can_big_gin"] = can_big_gin
            await self.send_json(player.player_id, {
                "type": "state_sync",
                "payload": state,
            })

    def start_disconnect_timer(self, player: Player, on_timeout) -> None:
        task = asyncio.create_task(self._disconnect_countdown(player, on_timeout))
        self._disconnect_tasks[player.player_id] = task

    async def _disconnect_countdown(self, player: Player, on_timeout) -> None:
        await asyncio.sleep(config.RECONNECT_TIMEOUT)
        if not player.connected:
            await on_timeout(player)

    def heartbeat(self, player_id: str) -> None:
        # Just update timestamp; connection is still alive
        pass
