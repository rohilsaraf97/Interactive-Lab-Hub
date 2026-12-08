#!/usr/bin/env python3
"""Glove Band - Raspberry Pi glove client.

Reads the five finger sensors through the MCP3008 (CH0 = thumb ... CH4 = pinky),
turns presses into taps with a strength (velocity), and sends them to the server.

Run on each Pi, for example:
    python3 pi_client.py --server ws://192.168.137.1:8080/ws/glove --part melody --name "Pi 1"

Other modes:
    --monitor   show live sensor bars (check wiring, no server needed)
    --mock      no sensors: type 1-5 + Enter to send taps (test on any computer)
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


def sensor_loop(adc, detectors, emit, stop):
    """Runs in its own thread: sample all fingers ~1000 times a second."""
    while not stop.is_set():
        now = time.monotonic()
        for ch, det in enumerate(detectors):
            vel = det.update(adc.read(ch), now)
            if vel is not None:
                emit({"type": "tap", "finger": ch, "vel": vel})
        time.sleep(0.0005)


def monitor(adc):
    """Print live bars for each finger so you can check the wiring."""
    print("Press each finger. Ctrl+C to stop.\n")
    try:
        while True:
            vals = [adc.read(ch) for ch in range(5)]
            bars = "  ".join(f"{FINGERS[i][:5]:>5} {'#' * int(v * 20):<20} {v:.2f}" for i, v in enumerate(vals))
            print("\r" + bars, end="", flush=True)
            time.sleep(0.05)
    except KeyboardInterrupt:
        print()


# --------------------------------------------------------------------------- network
async def sender(args, q):
    import websockets

    hello = {"type": "hello", "part": args.part, "name": args.name}
    while True:
        try:
            async with websockets.connect(args.server, ping_interval=5, ping_timeout=5) as ws:
                try:  # send each tap immediately instead of batching
                    sock = ws.transport.get_extra_info("socket")
                    sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                except Exception:
                    pass
                await ws.send(json.dumps(hello))
                print(f"Connected to {args.server} as {args.name} ({args.part}).")
                while not q.empty():  # drop taps made while disconnected
                    q.get_nowait()
                while True:
                    msg = await q.get()
                    await ws.send(json.dumps(msg))
                    if args.verbose:
                        print(f"tap {FINGERS[msg['finger']]:<6} vel {msg['vel']:.2f}")
        except asyncio.CancelledError:
            raise
        except Exception as e:  # server down, Wi-Fi dropped, etc.
            print(f"Can't reach server ({e.__class__.__name__}: {e}). Retrying in 2 s...")
            await asyncio.sleep(2)


def mock_input(emit, stop):
    print("Mock mode: type 1-5 (thumb..pinky) and press Enter. Several at once like '135' works too.")
    for line in sys.stdin:
        if stop.is_set():
            break
        for ch in line.strip():
            if ch in "12345":
                emit({"type": "tap", "finger": int(ch) - 1, "vel": 0.8})


async def main_async(args):
    loop = asyncio.get_running_loop()
    q: asyncio.Queue = asyncio.Queue()
    stop = threading.Event()

    def emit(msg):
        loop.call_soon_threadsafe(q.put_nowait, msg)

    if args.mock:
        threading.Thread(target=mock_input, args=(emit, stop), daemon=True).start()
    else:
        adc = MCP3008(args.spi_bus, args.spi_device)
        print(f"Reading MCP3008 via {adc.backend}. Calibrating - keep fingers off the sensors...")
        base = calibrate(adc)
        for i, b in enumerate(base):
            flag = "  <- high! pressed or miswired?" if b > 0.3 else ""
            print(f"  {FINGERS[i]:<6} rest level {b:.2f}{flag}")
        detectors = [TapDetector(b, on=args.threshold, off=args.threshold / 2) for b in base]
        threading.Thread(target=sensor_loop, args=(adc, detectors, emit, stop), daemon=True).start()

    try:
        await sender(args, q)
    finally:
        stop.set()


def main():
    p = argparse.ArgumentParser(description="Glove Band Pi glove client")
    p.add_argument("--server", default="ws://192.168.137.1:8080/ws/glove", help="server URL")
    p.add_argument("--part", choices=PARTS, default="melody", help="which instrument this glove plays")
    p.add_argument("--name", default=None, help="name shown in the game, e.g. 'Pi 1'")
    p.add_argument("--threshold", type=float, default=0.10, help="how far above rest counts as a tap (0-1)")
    p.add_argument("--spi-bus", type=int, default=0)
    p.add_argument("--spi-device", type=int, default=0, help="0 = CE0, 1 = CE1")
    p.add_argument("--monitor", action="store_true", help="show live sensor bars, no server")
    p.add_argument("--mock", action="store_true", help="no sensors: type 1-5 to tap")
    p.add_argument("-v", "--verbose", action="store_true", help="print every tap")
    args = p.parse_args()
    args.name = args.name or f"{args.part.title()} glove"

    if args.monitor:
        monitor(MCP3008(args.spi_bus, args.spi_device))
        return
    try:
        asyncio.run(main_async(args))
    except KeyboardInterrupt:
        print("\nBye.")


if __name__ == "__main__":
    main()
