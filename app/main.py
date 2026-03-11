from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
import os

from app.services.lobby_manager import LobbyManager
from app.services.connection_manager import ConnectionManager
from app.services.game_manager import GameManager
from app.routes.http import setup_http_routes
from app.routes.ws import setup_ws_routes

app = FastAPI(title="Gin Rummy Lobby")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")

# Shared service instances
lobby_mgr = LobbyManager()
conn_mgr = ConnectionManager()
game_mgr = GameManager(lobby_mgr, conn_mgr)

# Register routes
setup_http_routes(app, lobby_mgr, conn_mgr, game_mgr)
setup_ws_routes(app, lobby_mgr, conn_mgr, game_mgr)


@app.get("/")
async def index():
    return FileResponse(os.path.join(BASE_DIR, "static", "index.html"))
