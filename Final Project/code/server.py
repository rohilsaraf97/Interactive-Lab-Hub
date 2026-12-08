#!/usr/bin/env python3
"""Glove Band server.

Runs on the host computer. It does three things:
  1. Serves the game page at http://<this computer>:8080
  2. Accepts glove connections from the Raspberry Pis at  ws://<this computer>:8080/ws/glove
  3. Relays every glove tap to the game page(s) at        ws://<this computer>:8080/ws/game

Start it with:   python server.py            (default port 8080)
                 python server.py --port 9000
"""

import argparse
import itertools
import json
import logging
import socket
import time
from pathlib import Path

from aiohttp import WSMsgType, web

STATIC_DIR = Path(__file__).resolve().parent / "static"
PARTS = ("melody", "chord", "rhythm")

log = logging.getLogger("gloveband")

# Connected Pi gloves: websocket -> info dict
gloves: dict = {}
# Connected game pages (browsers)
game_pages: set = set()
_ids = itertools.count(1)


def glove_list():
    return [
        {
            "id": info["id"],
            "name": info["name"],
            "part": info["part"],
            "ip": info["ip"],
            "taps": info["taps"],
        }
        for info in gloves.values()
    ]


async def broadcast(message: dict):
    """Send a message to every open game page."""
    data = json.dumps(message)
    for ws in list(game_pages):
        if ws.closed:
            game_pages.discard(ws)
            continue
        try:
            await ws.send_str(data)
        except (ConnectionResetError, RuntimeError):
            game_pages.discard(ws)


async def broadcast_gloves():
    await broadcast({"type": "gloves", "gloves": glove_list()})


async def glove_socket(request: web.Request):
    """A Raspberry Pi glove connects here and streams taps."""
    ws = web.WebSocketResponse(heartbeat=5.0)
    await ws.prepare(request)
    info = {
        "id": next(_ids),
        "name": "Glove",
        "part": None,
        "ip": request.remote,
        "taps": 0,
        "connected": time.time(),
    }
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            try:
                data = json.loads(msg.data)
            except json.JSONDecodeError:
                continue

            kind = data.get("type")
            if kind == "hello":
                part = data.get("part")
                if part not in PARTS:
                    await ws.send_str(json.dumps({"type": "error", "error": f"part must be one of {PARTS}"}))
                    continue
                info["part"] = part
                info["name"] = str(data.get("name") or f"{part.title()} glove")[:32]
                gloves[ws] = info
                log.info("Glove connected: %s (%s) from %s", info["name"], part, info["ip"])
                await ws.send_str(json.dumps({"type": "welcome", "id": info["id"]}))
                await broadcast_gloves()

            elif kind == "tap" and ws in gloves:
                try:
                    finger = int(data.get("finger"))
                    vel = float(data.get("vel", 0.8))
                except (TypeError, ValueError):
                    continue
                if not 0 <= finger <= 4:
                    continue
                info["taps"] += 1
                await broadcast(
                    {
                        "type": "tap",
                        "part": info["part"],
                        "glove": info["id"],
                        "finger": finger,
                        "vel": max(0.05, min(1.0, vel)),
                    }
                )
    finally:
        if gloves.pop(ws, None):
            log.info("Glove disconnected: %s", info["name"])
            await broadcast_gloves()
    return ws


async def game_socket(request: web.Request):
    """The game page (browser) connects here to receive taps."""
    ws = web.WebSocketResponse(heartbeat=10.0)
    await ws.prepare(request)
    game_pages.add(ws)
    log.info("Game page connected from %s", request.remote)
    await ws.send_str(json.dumps({"type": "gloves", "gloves": glove_list()}))
    try:
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                try:
                    data = json.loads(msg.data)
                except json.JSONDecodeError:
                    continue
                # The page can ping to measure round-trip time.
                if data.get("type") == "ping":
                    await ws.send_str(json.dumps({"type": "pong", "t": data.get("t")}))
    finally:
        game_pages.discard(ws)
    return ws


async def index(_request):
    return web.FileResponse(STATIC_DIR / "index.html")


def local_ips():
    """Best guess at this computer's LAN address(es) for the Pis to use."""
    ips = set()
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))  # no packets are sent
            ips.add(s.getsockname()[0])
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


def make_app():
    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/ws/glove", glove_socket)
    app.router.add_get("/ws/game", game_socket)
    app.router.add_static("/static/", STATIC_DIR)
    return app


def main():
    parser = argparse.ArgumentParser(description="Glove Band server")
    parser.add_argument("--host", default="0.0.0.0", help="address to listen on (default: all)")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(message)s", datefmt="%H:%M:%S")
    print("\n  GLOVE BAND server")
    print(f"  Game page:   http://localhost:{args.port}")
    for ip in local_ips():
        print(f"  Pis connect: ws://{ip}:{args.port}/ws/glove")
    print()
    web.run_app(make_app(), host=args.host, port=args.port, print=None, access_log=None)


if __name__ == "__main__":
    main()
