#!/usr/bin/env python3
"""Glove Band server.

Runs on the host computer. It:
  1. Serves the big-screen game at  http://<this computer>:8080
     and the player page for phones at http://<this computer>:8080/phone
  2. Accepts glove connections from the Raspberry Pis at  ws://<this computer>:8080/ws/glove
  3. Pairs gloves with phones (each phone = one player with one glove) and sends every glove
     tap to the phone it is paired with (the phone shows the notes and judges the tap) and to the
     big screen, which plays the sound. Unpaired gloves play on the big screen as before.
  4. Keeps one clock for everyone, so all phones start a song on the same beat.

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
HANDS = ("left", "right")
SLOTS = ("glove",)  # each phone (player) pairs with one glove
CHEERS = ("👏", "🔥", "🎸", "🤘", "😂", "❤️")

log = logging.getLogger("gloveband")

gloves: dict = {}      # websocket -> glove info
phones: dict = {}      # websocket -> phone info
game_pages: set = set()  # big-screen pages
pairs: dict = {}       # "glove name#hand" -> (phone client id, slot); kept while the server runs
host_song: dict = {}   # song currently picked on the big screen
_ids = itertools.count(1)


def server_time() -> float:
    return time.monotonic()


def hand_key(name: str, hand: str) -> str:
    return f"{name}#{hand}"


# --------------------------------------------------------------------------- roster
def phone_by_cid(cid):
    for info in phones.values():
        if info["cid"] == cid:
            return info
    return None


def slots_of(cid):
    out = {s: None for s in SLOTS}
    for key, (owner, slot) in pairs.items():
        if owner == cid:
            name, hand = key.rsplit("#", 1)
            g = next((x for x in gloves.values() if x["name"] == name), None)
            out[slot] = {"glove": name, "hand": hand, "online": bool(g and hand in g["hands"])}
    return out


def glove_list():
    out = []
    for info in gloves.values():
        paired = {}
        for hand in info["hands"]:
            owner = pairs.get(hand_key(info["name"], hand))
            ph = phone_by_cid(owner[0]) if owner else None
            paired[hand] = ({"cid": owner[0], "phone": ph["name"] if ph else "(offline phone)", "slot": owner[1]}
                            if owner else None)
        out.append({
            "id": info["id"], "name": info["name"], "part": info["part"], "hands": info["hands"],
            "ip": info["ip"], "taps": info["taps"], "paired": paired,
            "free": all(v is None for v in paired.values()),
        })
    return out


def phone_list():
    return [{
        "cid": p["cid"], "name": p["name"], "color": p["color"], "parts": p["parts"], "ready": p["ready"],
        "state": p["state"], "slots": slots_of(p["cid"]), "ip": p["ip"],
    } for p in phones.values()]


async def send(ws, message: dict):
    if ws.closed:
        return
    try:
        await ws.send_str(json.dumps(message))
    except (ConnectionResetError, RuntimeError):
        pass


async def broadcast(targets, message: dict):
    data = json.dumps(message)
    for ws in list(targets):
        if ws.closed:
            continue
        try:
            await ws.send_str(data)
        except (ConnectionResetError, RuntimeError):
            pass


async def broadcast_roster():
    g, p = glove_list(), phone_list()
    await broadcast(game_pages, {"type": "gloves", "gloves": g})
    await broadcast(list(game_pages) + list(phones), {"type": "roster", "gloves": g, "phones": p})


def assign(key: str, phone: dict, slot: str):
    """Pair one glove hand with a phone slot (replacing whatever that slot had)."""
    for k, (owner, s) in list(pairs.items()):
        if owner == phone["cid"] and s == slot:
            del pairs[k]
    pairs[key] = (phone["cid"], slot)
    log.info("Paired %s -> %s (%s hand)", key, phone["name"], slot)


# --------------------------------------------------------------------------- gloves
async def glove_socket(request: web.Request):
    """A Raspberry Pi glove (one hand or both) connects here and streams taps."""
    ws = web.WebSocketResponse(heartbeat=5.0)
    await ws.prepare(request)
    info = {"id": next(_ids), "name": "Glove", "part": "melody", "hands": ["right"],
            "ip": request.remote, "taps": 0, "connected": time.time()}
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
                part = data.get("part") or "melody"
                if part not in PARTS:
                    await send(ws, {"type": "error", "error": f"part must be one of {PARTS}"})
                    continue
                hands = [h for h in (data.get("hands") or ["right"]) if h in HANDS] or ["right"]
                base = str(data.get("name") or f"{part.title()} glove")[:32]
                taken = {g["name"] for w, g in gloves.items() if w is not ws}
                name, n = base, 2
                while name in taken:
                    name, n = f"{base} {n}", n + 1
                info.update(part=part, hands=hands, name=name)
                gloves[ws] = info
                log.info("Glove connected: %s (%s hand%s, part %s) from %s", name, "+".join(hands),
                         "s" if len(hands) > 1 else "", part, info["ip"])
                await send(ws, {"type": "welcome", "id": info["id"], "name": name})
                await broadcast_roster()

            elif kind == "tap" and ws in gloves:
                try:
                    finger = int(data.get("finger"))
                    vel = max(0.05, min(1.0, float(data.get("vel", 0.8))))
                except (TypeError, ValueError):
                    continue
                hand = data.get("hand") if data.get("hand") in info["hands"] else info["hands"][0]
                if not 0 <= finger <= 4:
                    continue
                info["taps"] += 1
                await route_tap(info, hand, finger, vel)
    finally:
        if gloves.pop(ws, None):
            log.info("Glove disconnected: %s", info["name"])
            await broadcast_roster()
    return ws


async def route_tap(info, hand, finger, vel):
    key = hand_key(info["name"], hand)
    owner = pairs.get(key)

    # A phone waiting to pair takes the first tap from a glove hand nobody else owns.
    listener = next((p for p in phones.values() if p["listen"]), None)
    if listener:
        if owner is None or owner[0] == listener["cid"]:
            slot = listener["listen"]
            listener["listen"] = None
            assign(key, listener, slot)
            owner = pairs[key]
            await send(listener["ws"], {"type": "paired", "slot": slot, "glove": info["name"], "hand": hand})
            await broadcast_roster()
        else:
            other = phone_by_cid(owner[0])
            await send(listener["ws"], {"type": "pair-busy", "glove": info["name"], "hand": hand,
                                        "owner": other["name"] if other else "another phone"})

    if owner:
        phone = phone_by_cid(owner[0])
        if phone:
            # the phone shows it (judging + animation); the big screen plays its sound
            await send(phone["ws"], {"type": "tap", "slot": owner[1], "finger": finger, "vel": vel,
                                     "glove": info["name"], "hand": hand})
            await broadcast(game_pages, {"type": "phone-tap", "cid": phone["cid"], "name": phone["name"],
                                         "part": phone["parts"].get(owner[1]), "finger": finger, "vel": vel})
        return  # a paired glove never counts as anyone else's
    await broadcast(game_pages, {"type": "tap", "part": info["part"], "glove": info["id"],
                                 "hand": hand, "finger": finger, "vel": vel})


# --------------------------------------------------------------------------- phones
def clean_parts(parts):
    return {s: ((parts or {}).get(s) if (parts or {}).get(s) in PARTS else None) for s in SLOTS}


def free_part(exclude_ws=None):
    """First instrument no other phone has picked, so a new player gets something to do."""
    used = {p["parts"].get("glove") for w, p in phones.items() if w is not exclude_ws}
    return next((part for part in PARTS if part not in used), PARTS[0])


async def phone_socket(request: web.Request):
    """A player's phone connects here (one player, one glove)."""
    ws = web.WebSocketResponse(heartbeat=10.0)
    await ws.prepare(request)
    info = None
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            try:
                data = json.loads(msg.data)
            except json.JSONDecodeError:
                continue
            kind = data.get("type")

            if kind == "ping":
                await send(ws, {"type": "pong", "t": data.get("t"), "server": server_time()})
                continue

            if kind == "hello":
                cid = str(data.get("cid") or f"phone-{next(_ids)}")[:40]
                for w, p in list(phones.items()):  # same phone reconnecting: drop the old socket
                    if p["cid"] == cid and w is not ws:
                        phones.pop(w, None)
                        await w.close()
                info = {"ws": ws, "cid": cid, "name": str(data.get("name") or "Player")[:24],
                        "color": str(data.get("color") or "#3ee6ff")[:9],
                        "parts": clean_parts(data.get("parts")),
                        "ready": bool(data.get("ready", True)), "state": "lobby", "listen": None,
                        "ip": request.remote}
                if not info["parts"]["glove"]:
                    info["parts"]["glove"] = free_part(ws)
                phones[ws] = info
                log.info("Phone joined: %s (%s) from %s", info["name"], info["parts"]["glove"], info["ip"])
                await send(ws, {"type": "welcome", "cid": cid, "server": server_time()})
                if host_song:
                    await send(ws, {"type": "host-song", **host_song})
                await broadcast_roster()
                continue

            if info is None:
                continue

            if kind == "setup":
                if "name" in data:
                    info["name"] = str(data.get("name") or "Player")[:24]
                if "color" in data:
                    info["color"] = str(data.get("color") or "#3ee6ff")[:9]
                if "parts" in data:
                    info["parts"] = clean_parts(data["parts"])
                if "ready" in data:
                    info["ready"] = bool(data["ready"])
                await broadcast_roster()

            elif kind == "state":
                if data.get("state") in ("lobby", "solo", "playing", "results"):
                    info["state"] = data["state"]
                    await broadcast_roster()

            elif kind == "listen":
                slot = data.get("slot")
                info["listen"] = slot if slot in SLOTS else None
                if info["listen"]:  # only one phone listens at a time: newest wins
                    for p in phones.values():
                        if p is not info and p["listen"]:
                            p["listen"] = None
                            await send(p["ws"], {"type": "listen-cancelled"})

            elif kind == "pick":
                slot, name, hand = data.get("slot"), data.get("glove"), data.get("hand")
                g = next((x for x in gloves.values() if x["name"] == name), None)
                if slot not in SLOTS or not g or hand not in g["hands"]:
                    await send(ws, {"type": "error", "error": "That glove is not connected."})
                    continue
                key = hand_key(name, hand)
                owner = pairs.get(key)
                if owner and owner[0] != info["cid"]:
                    other = phone_by_cid(owner[0])
                    await send(ws, {"type": "pair-busy", "glove": name, "hand": hand,
                                    "owner": other["name"] if other else "another phone"})
                    continue
                if owner:
                    del pairs[key]
                assign(key, info, slot)
                await send(ws, {"type": "paired", "slot": slot, "glove": name, "hand": hand})
                await broadcast_roster()

            elif kind == "unpair":
                slot = data.get("slot")
                for k, (owner, s) in list(pairs.items()):
                    if owner == info["cid"] and s == slot:
                        del pairs[k]
                await broadcast_roster()

            elif kind in ("score", "result"):
                payload = {k: v for k, v in data.items() if k != "type"}
                out = {"type": "phone-" + kind, "cid": info["cid"], "name": info["name"], "color": info["color"], **payload}
                await broadcast(game_pages, out)
                if kind == "score":  # every phone shows the rest of the band's live scores
                    await broadcast([w for w in phones if w is not ws], out)

            elif kind == "event":  # FEVER, combo milestones and cheers, shown on every screen
                ev = data.get("kind")
                out = {"type": "phone-event", "cid": info["cid"], "name": info["name"], "color": info["color"], "kind": ev}
                if ev == "fever":
                    out["on"] = bool(data.get("on"))
                elif ev == "milestone":
                    try:
                        out["combo"] = int(data.get("combo") or 0)
                    except (TypeError, ValueError):
                        continue
                elif ev == "cheer":
                    now = time.monotonic()
                    if data.get("emoji") not in CHEERS or now - info.get("cheered", 0) < 0.35:
                        continue
                    info["cheered"] = now
                    out["emoji"] = data["emoji"]
                else:
                    continue
                await broadcast(list(game_pages) + [w for w in phones if w is not ws], out)
    finally:
        if info and phones.get(ws) is info:
            phones.pop(ws, None)
            log.info("Phone left: %s", info["name"])
            await broadcast_roster()
    return ws


# --------------------------------------------------------------------------- big screen
async def game_socket(request: web.Request):
    """The big-screen game page connects here: unpaired glove taps, the band roster, session control."""
    ws = web.WebSocketResponse(heartbeat=10.0)
    await ws.prepare(request)
    game_pages.add(ws)
    log.info("Game page connected from %s", request.remote)
    await send(ws, {"type": "gloves", "gloves": glove_list()})
    await send(ws, {"type": "roster", "gloves": glove_list(), "phones": phone_list()})
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            try:
                data = json.loads(msg.data)
            except json.JSONDecodeError:
                continue
            kind = data.get("type")
            if kind == "ping":
                await send(ws, {"type": "pong", "t": data.get("t"), "server": server_time()})
            elif kind == "host-song":
                host_song.clear()
                host_song.update({k: data.get(k) for k in ("id", "title", "bpm", "length")})
                await broadcast(phones, {"type": "host-song", **host_song})
            elif kind == "start":
                start = {k: v for k, v in data.items() if k != "type"}
                log.info("Band start: %s for %d phone(s)", start.get("title"), len(phones))
                await broadcast(phones, {"type": "start", **start})
            elif kind == "stop":
                await broadcast(phones, {"type": "stop"})
    finally:
        game_pages.discard(ws)
    return ws


# --------------------------------------------------------------------------- pages
async def index(_request):
    return web.FileResponse(STATIC_DIR / "index.html")


async def phone_page(_request):
    return web.FileResponse(STATIC_DIR / "phone.html")


def local_ips():
    """Best guess at this computer's LAN address(es) for the Pis and phones to use."""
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


async def api_info(request):
    port = request.url.port or 80
    ips = local_ips()
    host = request.url.host
    urls = [f"http://{ip}:{port}/phone" for ip in ips]
    if host not in ("localhost", "127.0.0.1") and f"http://{host}:{port}/phone" not in urls:
        urls.insert(0, f"http://{host}:{port}/phone")
    return web.json_response({"phoneUrls": urls, "port": port})


async def api_qr(request):
    """QR code (SVG) for the phone link, so players can scan it from the big screen."""
    data = request.query.get("url", "")[:200]
    try:
        import qrcode
        import qrcode.image.svg
    except ImportError:
        raise web.HTTPNotFound(text="qrcode not installed")
    img = qrcode.make(data, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=2)
    return web.Response(text=img.to_string(encoding="unicode"), content_type="image/svg+xml")


def make_app():
    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/phone", phone_page)
    app.router.add_get("/p", phone_page)
    app.router.add_get("/api/info", api_info)
    app.router.add_get("/api/qr.svg", api_qr)
    app.router.add_get("/ws/glove", glove_socket)
    app.router.add_get("/ws/game", game_socket)
    app.router.add_get("/ws/phone", phone_socket)
    app.router.add_static("/static/", STATIC_DIR)
    return app


def main():
    parser = argparse.ArgumentParser(description="Glove Band server")
    parser.add_argument("--host", default="0.0.0.0", help="address to listen on (default: all)")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(message)s", datefmt="%H:%M:%S")
    print("\n  GLOVE BAND server")
    print(f"  Big screen:  http://localhost:{args.port}")
    for ip in local_ips():
        print(f"  Phones:      http://{ip}:{args.port}/phone")
        print(f"  Pis connect: ws://{ip}:{args.port}/ws/glove")
    print()
    web.run_app(make_app(), host=args.host, port=args.port, print=None, access_log=None)


if __name__ == "__main__":
    main()
