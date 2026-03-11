import logging

from app.services.lobby_manager import LobbyManager
from app.services.connection_manager import ConnectionManager
from app.services.gin_engine import (
    draw_stock, draw_discard, discard_card, knock, declare_gin, big_gin,
    start_new_round, pass_upcard,
)
from app.models.lobby import Lobby

logger = logging.getLogger("gin_rummy")
logger.setLevel(logging.DEBUG)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s [GIN] %(message)s", datefmt="%H:%M:%S"))
    logger.addHandler(handler)


class GameManager:
    def __init__(self, lobby_mgr: LobbyManager, conn_mgr: ConnectionManager):
        self.lobby_mgr = lobby_mgr
        self.conn_mgr = conn_mgr

    async def handle_action(self, lobby: Lobby, player_id: str, action: str, payload: dict) -> None:
        gs = lobby.game_state
        if not gs:
            await self._send_error(player_id, "No active game.")
            return

        name_map = {p.player_id: p.display_name for p in lobby.players}
        display = name_map.get(player_id, player_id)

        # Log before state
        logger.info(
            f"ACTION: player={display} action={action} payload={payload} | "
            f"phase={gs.phase} turn={name_map.get(gs.current_player_id, '?')} "
            f"has_drawn={gs.has_drawn} hand_size={len(gs.hands.get(player_id, []))}"
        )

        error = None
        if action == "draw_stock":
            error = draw_stock(gs, player_id)
        elif action == "draw_discard":
            error = draw_discard(gs, player_id)
        elif action == "discard_card":
            card_id = payload.get("card_id", "")
            error = discard_card(gs, player_id, card_id)
        elif action == "knock":
            card_id = payload.get("card_id", "")
            error = knock(gs, player_id, card_id)
        elif action == "declare_gin":
            card_id = payload.get("card_id", "")
            error = declare_gin(gs, player_id, card_id)
        elif action == "big_gin":
            error = big_gin(gs, player_id)
        elif action == "pass_upcard":
            error = pass_upcard(gs, player_id)
        elif action == "next_round":
            if gs.phase == "round_over":
                start_new_round(gs)
            else:
                error = "Cannot start next round now."
        else:
            error = f"Unknown action: {action}"

        if error:
            logger.warning(f"REJECTED: player={display} action={action} reason={error}")
            await self._send_error(player_id, error)
            return

        # Log after state
        logger.info(
            f"RESULT:  phase={gs.phase} turn={name_map.get(gs.current_player_id, '?')} "
            f"has_drawn={gs.has_drawn} hand_size={len(gs.hands.get(player_id, []))}"
        )

        # Replace player_ids with display names in action log
        gs.action_log = [self._replace_ids(msg, name_map) for msg in gs.action_log]

        # Broadcast updated state
        await self.conn_mgr.send_state_to_lobby(lobby)

        # If match over, update lobby status
        if gs.phase == "match_over":
            lobby.status = "finished"

    async def _send_error(self, player_id: str, msg: str) -> None:
        await self.conn_mgr.send_json(player_id, {
            "type": "error",
            "payload": {"message": msg},
        })

    def _replace_ids(self, msg: str, name_map: dict) -> str:
        for pid, name in name_map.items():
            msg = msg.replace(pid, name)
        return msg
