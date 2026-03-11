from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.services.gin_engine import generate_hint

router = APIRouter(prefix="/api")


def setup_http_routes(app, lobby_mgr, conn_mgr, game_mgr):

    @router.get("/lobbies")
    async def list_lobbies():
        return lobby_mgr.list_joinable()

    @router.post("/lobbies")
    async def create_lobby(request: Request):
        body = await request.json()
        name = body.get("display_name", "").strip()
        if not name:
            return JSONResponse({"error": "Display name required."}, status_code=400)
        lobby, player = lobby_mgr.create_lobby(name)
        return {
            "lobby": lobby.to_dict(),
            "player": player.to_dict(private=True),
        }

    @router.post("/lobbies/join")
    async def join_lobby(request: Request):
        body = await request.json()
        name = body.get("display_name", "").strip()
        code = body.get("join_code", "").strip()
        if not name:
            return JSONResponse({"error": "Display name required."}, status_code=400)
        if not code:
            return JSONResponse({"error": "Join code required."}, status_code=400)
        result = lobby_mgr.join_lobby(code, name)
        if result[0] is None:
            return JSONResponse({"error": result[1]}, status_code=400)
        lobby, player = result
        return {
            "lobby": lobby.to_dict(),
            "player": player.to_dict(private=True),
        }

    @router.post("/lobbies/{code}/leave")
    async def leave_lobby(code: str, request: Request):
        body = await request.json()
        pid = body.get("player_id", "")
        lobby = lobby_mgr.leave_lobby(pid)
        if not lobby:
            return JSONResponse({"error": "Not found."}, status_code=404)
        for p in lobby.players:
            await conn_mgr.send_json(p.player_id, {
                "type": "lobby_update",
                "payload": lobby.to_dict(),
            })
        return {"ok": True}

    @router.get("/lobbies/{code}")
    async def get_lobby(code: str):
        lobby = lobby_mgr.get_lobby_by_code(code)
        if not lobby:
            return JSONResponse({"error": "Not found."}, status_code=404)
        return lobby.to_dict()

    @router.get("/hint")
    async def get_hint(request: Request):
        token = request.query_params.get("token", "")
        player = lobby_mgr.player_by_token(token)
        if not player or not player.lobby_id:
            return JSONResponse({"error": "Not in game."}, status_code=404)
        lobby = lobby_mgr.get_lobby(player.lobby_id)
        if not lobby or not lobby.game_state:
            return JSONResponse({"error": "No active game."}, status_code=404)
        gs = lobby.game_state
        hand = gs.hands.get(player.player_id, [])
        discard_top = gs.discard_pile[-1] if gs.discard_pile else None
        is_my_turn = gs.current_player_id == player.player_id
        hint = generate_hint(hand, discard_top, gs.phase if is_my_turn else "waiting", gs.has_drawn)
        return hint

    app.include_router(router)
