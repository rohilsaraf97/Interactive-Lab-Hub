#!/usr/bin/env python3
"""Glove Band - Raspberry Pi glove client.

Reads the finger sensors through an MCP3008 (CH0 = thumb ... CH4 = pinky),
turns presses into taps with a strength (velocity), and sends them to the server.

One Pi can run one glove or a pair:
    --hand right            one glove, one MCP3008 on CE0 (default)
    --hand left             one glove, one MCP3008 on CE0
    --hand both             a pair: left glove's MCP3008 on CE0, right glove's on CE1

Run on each Pi, for example:
    python3 pi_client.py --server ws://192.168.137.1:8080/ws/glove --hand both --name "Pi 1"

Then open http://<computer>:8080/phone on a phone and pair it with the gloves by tapping a finger.

Other modes:
    --monitor   show live sensor bars (check wiring, no server needed)
    --mock      no sensors: type 1-5 (left/only hand) or 6-0 (right hand) + Enter to send taps
"""

import argparse
import asyncio
import json
import socket
import sys
import threading
import time

PARTS = ("melody", "chord", "rhythm")
FINGERS = ("thumb", "index", "middle", "ring", "pinky")
HAND_DEVICES = {"left": 0, "right": 1}  # with --hand both: which CE pin each glove's chip uses


# --------------------------------------------------------------------------- sensors
class MCP3008:
    """Reads MCP3008 channels as 0.0-1.0. Uses spidev (fast); falls back to gpiozero."""

    def __init__(self, bus=0, device=0):
        try:
            import spidev  # preinstalled on Raspberry Pi OS

            self.spi = spidev.SpiDev()
            self.spi.open(bus, device)
            self.spi.max_speed_hz = 1_000_000  # MCP3008 tops out at 1.35 MHz on 3.3 V
            self.spi.mode = 0
            self.read = self._read_spidev
            self.backend = "spidev"
        except Exception:
            from gpiozero import MCP3008 as Gz

            self._chs = [Gz(channel=c, port=bus, device=device) for c in range(5)]
            self.read = lambda ch: self._chs[ch].value
            self.backend = "gpiozero"

    def _read_spidev(self, ch):
        r = self.spi.xfer2([1, (8 + ch) << 4, 0])
        return (((r[1] & 3) << 8) | r[2]) / 1023.0


class TapDetector:
    """Turns one finger's readings into taps.

    A tap starts when the reading rises `on` above the resting baseline. We then
    watch a few milliseconds for the peak (that sets the strength), send the tap,
    and wait for the reading to fall back below `off` before the finger can fire again.
    """

    def __init__(self, baseline, on=0.10, off=0.05, peak_ms=6.0, refractory_ms=40.0):
        self.baseline = baseline
        self.on_level = baseline + on
        self.off_level = baseline + off
        self.peak_s = peak_ms / 1000.0
        self.refractory_s = refractory_ms / 1000.0
        self.state = "idle"
        self.t0 = 0.0
        self.peak = 0.0
        self.released = -1.0

    def update(self, v, now):
        """Feed one reading. Returns a velocity (0-1) when a tap fires, else None."""
        if self.state == "idle":
            if v >= self.on_level and now - self.released >= self.refractory_s:
                self.state, self.t0, self.peak = "rising", now, v
            return None
        if self.state == "rising":
            self.peak = max(self.peak, v)
            if now - self.t0 >= self.peak_s or v < self.peak - 0.03:
                self.state = "held"
                span = max(0.05, 0.75 - self.baseline)
                vel = ((self.peak - self.baseline) / span) ** 0.7
                return round(max(0.15, min(1.0, vel)), 3)
            return None
        # held: wait for release
        if v <= self.off_level:
            self.state = "idle"
            self.released = now
        return None


def calibrate(adc, seconds=1.0):
    """Average each finger with nothing pressed to find its resting level."""
    sums, n = [0.0] * 5, 0
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        for ch in range(5):
            sums[ch] += adc.read(ch)
        n += 1
        time.sleep(0.002)
    return [s / n for s in sums]


def sensor_loop(gloves, emit, stop):
    """Runs in its own thread: sample every finger of every glove ~1000 times a second.

    gloves: list of (hand, adc, detectors)."""
    while not stop.is_set():
        now = time.monotonic()
        for hand, adc, detectors in gloves:
            for ch, det in enumerate(detectors):
                vel = det.update(adc.read(ch), now)
                if vel is not None:
                    emit({"type": "tap", "hand": hand, "finger": ch, "vel": vel})
        time.sleep(0.0005)


def monitor(adcs):
    """Print live bars for each finger so you can check the wiring. adcs: list of (hand, adc)."""
    print("Press each finger. Ctrl+C to stop.\n" + "\n" * len(adcs))
    try:
        while True:
            lines = []
            for hand, adc in adcs:
                vals = [adc.read(ch) for ch in range(5)]
                bars = "  ".join(f"{FINGERS[i][:5]:>5} {'#' * int(v * 12):<12} {v:.2f}" for i, v in enumerate(vals))
                lines.append(f"{hand[0].upper()}  {bars}")
            print(f"\033[{len(lines)}F" + "\n".join(lines), flush=True)
            time.sleep(0.05)
    except KeyboardInterrupt:
        print()


# --------------------------------------------------------------------------- network
async def sender(args, q):
    import websockets

    hello = {"type": "hello", "part": args.part, "name": args.name, "hands": args.hands}
    while True:
        try:
            async with websockets.connect(args.server, ping_interval=5, ping_timeout=5) as ws:
                try:  # send each tap immediately instead of batching
                    sock = ws.transport.get_extra_info("socket")
                    sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                except Exception:
                    pass
                await ws.send(json.dumps(hello))
                print(f"Connected to {args.server} as {args.name} ({' + '.join(args.hands)} hand"
                      f"{'s' if len(args.hands) > 1 else ''}). Pair it from a phone: {args.phone_hint}")
                while not q.empty():  # drop taps made while disconnected
                    q.get_nowait()
                while True:
                    msg = await q.get()
                    await ws.send(json.dumps(msg))
                    if args.verbose:
                        print(f"tap {msg['hand']:<5} {FINGERS[msg['finger']]:<6} vel {msg['vel']:.2f}")
        except asyncio.CancelledError:
            raise
        except Exception as e:  # server down, Wi-Fi dropped, etc.
            print(f"Can't reach server ({e.__class__.__name__}: {e}). Retrying in 2 s...")
            await asyncio.sleep(2)


def mock_input(hands, emit, stop):
    first, second = hands[0], hands[-1]
    if len(hands) > 1:
        print("Mock mode: type 1-5 (left thumb..pinky) or 6-0 (right thumb..pinky) and press Enter. '16' taps both thumbs.")
    else:
        print(f"Mock mode ({first} hand): type 1-5 (thumb..pinky) and press Enter. Several at once like '135' works too.")
    for line in sys.stdin:
        if stop.is_set():
            break
        for ch in line.strip():
            if ch in "12345":
                emit({"type": "tap", "hand": first, "finger": int(ch) - 1, "vel": 0.8})
            elif ch in "67890" and len(hands) > 1:
                emit({"type": "tap", "hand": second, "finger": "67890".index(ch), "vel": 0.8})


async def main_async(args):
    loop = asyncio.get_running_loop()
    q: asyncio.Queue = asyncio.Queue()
    stop = threading.Event()

    def emit(msg):
        loop.call_soon_threadsafe(q.put_nowait, msg)

    if args.mock:
        threading.Thread(target=mock_input, args=(args.hands, emit, stop), daemon=True).start()
    else:
        gl = []
        for hand, adc in open_adcs(args):
            print(f"{hand.title()} glove: MCP3008 on CE{device_for(args, hand)} via {adc.backend}. "
                  "Calibrating - keep fingers off the sensors...")
            base = calibrate(adc)
            for i, b in enumerate(base):
                flag = "  <- high! pressed or miswired?" if b > 0.3 else ""
                print(f"  {FINGERS[i]:<6} rest level {b:.2f}{flag}")
            gl.append((hand, adc, [TapDetector(b, on=args.threshold, off=args.threshold / 2) for b in base]))
        threading.Thread(target=sensor_loop, args=(gl, emit, stop), daemon=True).start()

    try:
        await sender(args, q)
    finally:
        stop.set()


def device_for(args, hand):
    return HAND_DEVICES[hand] if len(args.hands) > 1 else args.spi_device


def open_adcs(args):
    return [(hand, MCP3008(args.spi_bus, device_for(args, hand))) for hand in args.hands]


def main():
    p = argparse.ArgumentParser(description="Glove Band Pi glove client")
    p.add_argument("--server", default="ws://192.168.137.1:8080/ws/glove", help="server URL")
    p.add_argument("--hand", choices=("left", "right", "both"), default="right",
                   help="which glove(s) this Pi reads; both = left chip on CE0, right chip on CE1")
    p.add_argument("--part", choices=PARTS, default="melody",
                   help="instrument when NOT paired with a phone (big-screen mode)")
    p.add_argument("--name", default=None, help="name shown on the phones and big screen (default: this Pi's hostname)")
    p.add_argument("--threshold", type=float, default=0.10, help="how far above rest counts as a tap (0-1)")
    p.add_argument("--spi-bus", type=int, default=0)
    p.add_argument("--spi-device", type=int, default=0, help="one glove: 0 = CE0, 1 = CE1")
    p.add_argument("--monitor", action="store_true", help="show live sensor bars, no server")
    p.add_argument("--mock", action="store_true", help="no sensors: type 1-5 to tap (6-0 = right hand with --hand both)")
    p.add_argument("-v", "--verbose", action="store_true", help="print every tap")
    args = p.parse_args()
    args.hands = ["left", "right"] if args.hand == "both" else [args.hand]
    args.name = args.name or socket.gethostname().split(".")[0] or "Glove"
    host = args.server.split("//", 1)[-1].split("/", 1)[0]
    args.phone_hint = f"open http://{host}/phone"

    if args.monitor:
        monitor(open_adcs(args))
        return
    try:
        asyncio.run(main_async(args))
    except KeyboardInterrupt:
        print("\nBye.")


if __name__ == "__main__":
    main()
