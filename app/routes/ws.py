import json
from fastapi import WebSocket, WebSocketDisconnect


def setup_ws_routes(app, lobby_mgr, conn_mgr, game_mgr):

    @app.websocket("/ws")
    async def websocket_endpoint(ws: WebSocket):
        player = None
        lobby = None

        try:
            # Must accept before receiving any messages
            await ws.accept()

            # Wait for hello message to identify the player
            raw = await ws.receive_text()
            data = json.loads(raw) if isinstance(raw, str) else raw

            if data.get("type") != "hello":
                await ws.close(code=4000, reason="Expected hello message")
                return

            payload = data.get("payload", {})
            token = payload.get("session_token", "")
            lobby_code = payload.get("lobby_code", "")

            player = lobby_mgr.player_by_token(token)
            if not player:
                await ws.close(code=4001, reason="Invalid session")
                return

            lobby = lobby_mgr.get_lobby(player.lobby_id) if player.lobby_id else None
            if not lobby:
                await ws.close(code=4002, reason="No lobby")
                return

            was_reconnect = not player.connected
            await conn_mgr.connect(player, ws)

            # If reconnecting, notify opponent
            if was_reconnect:
                for p in lobby.players:
                    if p.player_id != player.player_id:
                        await conn_mgr.send_json(p.player_id, {
                            "type": "player_reconnected",
                            "payload": {"player_id": player.player_id, "display_name": player.display_name},
                        })

            # Send lobby state to ALL players (so host sees joiner arrive)
            for p in lobby.players:
                await conn_mgr.send_json(p.player_id, {
                    "type": "lobby_update",
                    "payload": lobby.to_dict(),
                })

            # If game in progress, send state sync
            if lobby.game_state:
                await conn_mgr.send_state_to_lobby(lobby)

            # If lobby just became full, show settings screen (instead of auto-start)
            if lobby.status == "full" and not lobby.game_state:
                lobby.ready_players.clear()
                for p in lobby.players:
                    if p.player_id not in lobby.card_back_colors:
                        lobby.card_back_colors[p.player_id] = "#c0392b"
                name_map = {p.player_id: p.display_name for p in lobby.players}
                for p in lobby.players:
                    await conn_mgr.send_json(p.player_id, {
                        "type": "show_settings",
                        "payload": {
                            "card_back_colors": lobby.card_back_colors,
                            "ready_players": list(lobby.ready_players),
                            "player_names": name_map,
                        },
                    })

            # Main message loop
            while True:
                raw = await ws.receive_text()
                data = json.loads(raw) if isinstance(raw, str) else raw
                msg_type = data.get("type", "")

                if msg_type == "heartbeat":
                    conn_mgr.heartbeat(player.player_id)

                elif msg_type == "player_action":
                    action_payload = data.get("payload", {})
                    action = action_payload.get("action", "")
                    await game_mgr.handle_action(lobby, player.player_id, action, action_payload)

                elif msg_type == "update_settings":
                    sp = data.get("payload", {})
                    color = sp.get("card_back_color", "")
                    if color and lobby:
                        lobby.card_back_colors[player.player_id] = color
                        name_map = {p.player_id: p.display_name for p in lobby.players}
                        for p in lobby.players:
                            await conn_mgr.send_json(p.player_id, {
                                "type": "settings_update",
                                "payload": {
                                    "card_back_colors": lobby.card_back_colors,
                                    "ready_players": list(lobby.ready_players),
                                    "player_names": name_map,
                                },
                            })

                elif msg_type == "player_ready":
                    if lobby:
                        lobby.ready_players.add(player.player_id)
                        name_map = {p.player_id: p.display_name for p in lobby.players}
                        for p in lobby.players:
                            await conn_mgr.send_json(p.player_id, {
                                "type": "settings_update",
                                "payload": {
                                    "card_back_colors": lobby.card_back_colors,
                                    "ready_players": list(lobby.ready_players),
                                    "player_names": name_map,
                                },
                            })
                        # If both players ready, start the game
                        if len(lobby.ready_players) >= 2:
                            lobby_mgr.start_game(lobby.lobby_id)
                            for p in lobby.players:
                                await conn_mgr.send_json(p.player_id, {
                                    "type": "match_started",
                                    "payload": {"message": "Game on!"},
                                })
                            await conn_mgr.send_state_to_lobby(lobby)

                elif msg_type == "poke":
                    if lobby:
                        for p in lobby.players:
                            if p.player_id != player.player_id:
                                await conn_mgr.send_json(p.player_id, {
                                    "type": "poked",
                                    "payload": {"from": player.display_name},
                                })

                elif msg_type == "leave_lobby":
                    lobby_mgr.leave_lobby(player.player_id)
                    for p in lobby.players:
                        await conn_mgr.send_json(p.player_id, {
                            "type": "lobby_update",
                            "payload": lobby.to_dict(),
                        })
                        if lobby.game_state and lobby.game_state.phase == "match_over":
                            await conn_mgr.send_state_to_lobby(lobby)
                    break

        except WebSocketDisconnect:
            pass
        except Exception as e:
            print(f"WS error: {e}")
        finally:
            if player:
                conn_mgr.disconnect(player)
                if lobby and lobby.status in ("in_progress", "reconnect_pending"):
                    lobby.status = "reconnect_pending"
                    # Notify opponent about disconnect
                    for p in lobby.players:
                        if p.player_id != player.player_id:
                            await conn_mgr.send_json(p.player_id, {
                                "type": "player_disconnected",
                                "payload": {
                                    "player_id": player.player_id,
                                    "display_name": player.display_name,
                                    "timeout": 30,
                                },
                            })
                    # Start disconnect timer
                    async def on_timeout(p):
                        if not p.connected and lobby:
                            lobby_mgr.forfeit(lobby, p.player_id)
                            for op in lobby.players:
                                if op.player_id != p.player_id:
                                    await conn_mgr.send_json(op.player_id, {
                                        "type": "match_end",
                                        "payload": {
                                            "reason": "forfeit",
                                            "message": f"{p.display_name} disconnected. You win!",
                                        },
                                    })
                                    if lobby.game_state:
                                        state = lobby.game_state.to_dict_for_player(op.player_id)
                                        name_map = {pl.player_id: pl.display_name for pl in lobby.players}
                                        state["player_names"] = name_map
                                        await conn_mgr.send_json(op.player_id, {
                                            "type": "state_sync",
                                            "payload": state,
                                        })

                    conn_mgr.start_disconnect_timer(player, on_timeout)
