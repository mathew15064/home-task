"""Real HTTP + RFC6455 WebSocket integration test, no external Python package."""
import base64
import hashlib
import json
import math
import os
from pathlib import Path
import select
import socket
import sqlite3
import struct
import subprocess
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
BIN = Path(os.environ.get("ARENA_BINARY", str(ROOT / "target/debug/ancient-arena")))


class Server:
    def __init__(self, path):
        self.proc = subprocess.Popen(
            [str(BIN)], cwd=ROOT, env={**os.environ, "ARENA_BIND": "127.0.0.1:0",
                                     "ARENA_DB": str(path), "ARENA_BOTS": "0"},
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        line = self.proc.stdout.readline()
        assert "listening on" in line, line
        self.addr = line.strip().split()[-1]
        with urllib.request.urlopen(f"http://{self.addr}/health/live", timeout=3) as response:
            assert response.read() == b"ok"
        with urllib.request.urlopen(f"http://{self.addr}/", timeout=3) as response:
            assert b"/game.js" in response.read()

    def close(self):
        self.proc.terminate()
        self.proc.wait(timeout=5)
        error = self.proc.stderr.read()
        assert "panicked" not in error and "SQLite save failed" not in error, error


class Client:
    def __init__(self, server, name, cls=1, token=None, **join_options):
        host, port = server.addr.split(":")
        self.sock = socket.create_connection((host, int(port)), timeout=3)
        self.sock.settimeout(3)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET /ws/game HTTP/1.1\r\nHost: {server.addr}\r\n"
                           f"Origin: http://{server.addr}\r\nUpgrade: websocket\r\n"
                           f"Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                           f"Sec-WebSocket-Key: {key}\r\n\r\n").encode())
        self.buf = b""
        while b"\r\n\r\n" not in self.buf:
            self.buf += self.sock.recv(4096)
        header, self.buf = self.buf.split(b"\r\n\r\n", 1)
        assert b"101 Switching Protocols" in header, header
        expected = base64.b64encode(hashlib.sha1(
            (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())
        assert expected in header
        self.welcome = None
        self.snap = None
        self.error = None
        self.seq = self.cast_id = 0
        self.shots_seen = set()
        self.events_seen = {}
        self.send({"type": "join", "version": 1, "name": name, "class": cls,
                   "color": 0, "guest_token": token, "compact": os.environ.get("ARENA_COMPACT") == "1", **join_options})
        deadline = time.monotonic() + 4
        while not self.welcome and not self.error and time.monotonic() < deadline:
            self.pump(.1)
        assert self.welcome or self.error, "join timeout"

    def frame(self, payload, op=1):
        mask = os.urandom(4)
        n = len(payload)
        header = bytes([128 | op, 128 | (n if n < 126 else 126)])
        if n >= 126:
            header += struct.pack("!H", n)
        masked = bytes(v ^ mask[i % 4] for i, v in enumerate(payload))
        self.sock.sendall(header + mask + masked)

    def send(self, data):
        self.frame(json.dumps(data, separators=(",", ":")).encode())

    def pump(self, timeout=0):
        if select.select([self.sock], [], [], timeout)[0]:
            block = self.sock.recv(65536)
            if not block:
                return
            self.buf += block
        while len(self.buf) >= 2:
            b0, b1 = self.buf[:2]
            n = b1 & 127
            off = 2
            if n == 126:
                if len(self.buf) < 4:
                    return
                n = struct.unpack("!H", self.buf[2:4])[0]
                off = 4
            elif n == 127:
                if len(self.buf) < 10:
                    return
                n = struct.unpack("!Q", self.buf[2:10])[0]
                off = 10
            if len(self.buf) < off + n:
                return
            payload, self.buf = self.buf[off:off+n], self.buf[off+n:]
            op = b0 & 15
            if op == 9:
                self.frame(payload, 10)
            elif op in (1, 2):
                data = json.loads(payload)
                if data.get("type") == "welcome":
                    self.welcome = data
                elif data.get("type") == "error":
                    self.error = data
                elif data.get("me"):
                    if self.snap is not None:
                        for field in ("obstacles", "scores"):
                            if field not in data:
                                data[field] = self.snap[field]
                    assert "obstacles" in data and "scores" in data
                    self.snap = data
                    self.shots_seen.update(s["id"] for s in data["shots"])
                    for event in data.get("events", []):
                        assert event["id"] not in self.events_seen, "duplicate event on same socket"
                        assert event["tick"] <= data["tick"]
                        self.events_seen[event["id"]] = event

    def input(self, x=0, y=0, aim=0, cast=0):
        self.seq += 1
        if cast:
            self.cast_id += 1
        self.send(dict(seq=self.seq, x=x, y=y, aim=aim, distance=350,
                       cast=cast, cast_id=self.cast_id))

    def leave(self):
        self.send({"type": "leave"})
        self.sock.close()

    def drop(self):
        self.sock.close()


def cycle(a, b, x=0, y=0, aim=0, cast=0):
    a.input(x, y, aim, cast)
    b.input()
    end = time.monotonic() + .07
    while time.monotonic() < end:
        a.pump(.006)
        b.pump(.006)


def until(a, b, condition, seconds=4):
    end = time.monotonic() + seconds
    while not condition() and time.monotonic() < end:
        cycle(a, b)
    assert condition(), "condition timeout"


def pos(p):
    return p["p"]["x"], p["p"]["y"]


def dist(a, b):
    return math.hypot(a[0]-b[0], a[1]-b[1])


def other(client, other_id):
    return next((p for p in client.snap["players"] if p["id"] == other_id), None)


def path_clear(a, b, obstacles, padding=30):
    dx, dy = b[0]-a[0], b[1]-a[1]
    den = dx*dx+dy*dy
    for o in obstacles:
        if o["kind"] == 3:
            continue
        p = pos(o)
        t = max(0, min(1, ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/den)) if den else 0
        if dist(p, (a[0]+t*dx, a[1]+t*dy)) < o["r"]+padding:
            return False
    return True


def choose_direction(a, b, obstacles):
    aim = math.atan2(b[1]-a[1], b[0]-a[0])
    for offset in (0, .5, -.5, 1, -1, 1.5, -1.5, 2, -2, math.pi):
        ang = aim+offset
        x, y = math.cos(ang), math.sin(ang)
        dest = (a[0]+x*65, a[1]+y*65)
        if all(24 <= v <= 3976 for v in dest) and path_clear(a, dest, obstacles, 24):
            return x, y
    return 0, 0


def main():
    with tempfile.TemporaryDirectory(prefix="ancient-arena-test-") as temp:
        db = Path(temp)/"game.db"
        server = Server(db)
        a = b = None
        try:
            a = Client(server, "Player Alpha", 4)
            b = Client(server, "Player Beta", 1)
            assert a.welcome["room"] == b.welcome["room"]
            assert a.welcome["id"] != b.welcome["id"]
            aid, bid = a.welcome["id"], b.welcome["id"]
            until(a, b, lambda: a.snap and b.snap and other(a, bid) and other(b, aid))
            assert a.snap["online"] == b.snap["online"] == 2
            print("PASS two independent WebSockets see each other, same room", flush=True)
            start = pos(a.snap["me"])
            for _ in range(8):
                x,y = choose_direction(pos(a.snap["me"]),pos(b.snap["me"]),a.snap["obstacles"])
                cycle(a,b,x,y)
            assert dist(start,pos(a.snap["me"])) > 30
            until(a,b,lambda: other(b,aid) and dist(pos(other(b,aid)),pos(a.snap["me"]))<40)
            print("PASS authoritative movement replicated to second client", flush=True)
            until(a,b,lambda:not a.snap["me"]["protected"] and not b.snap["me"]["protected"],5)
            hp0 = b.snap["me"]["hp"]
            fired = False
            end = time.monotonic()+25
            while b.snap["me"]["hp"]>0 and time.monotonic()<end:
                p,q = pos(a.snap["me"]),pos(b.snap["me"])
                d = dist(p,q)
                aim = math.atan2(q[1]-p[1],q[0]-p[0])
                clear = path_clear(p,q,a.snap["obstacles"],18)
                if d>350 or not clear:
                    x,y=choose_direction(p,q,a.snap["obstacles"])
                    cycle(a,b,x,y,aim)
                else:
                    cast = 2 if a.snap["cooldown"]==0 else 0
                    fired |= bool(cast)
                    cycle(a,b,0,0,aim,cast)
            assert fired and a.shots_seen, "no projectile"
            assert b.snap["me"]["hp"] == 0, f"combat did not kill, hp={b.snap['me']['hp']} (initial {hp0})"
            until(a,b,lambda:a.snap["me"]["kills"]==1 and b.snap["me"]["deaths"]==1)
            assert any(s["id"]==aid and s["kills"]==1 for s in b.snap["scores"])
            if a.welcome.get("events")==1:
                assert any(e["kind"]=="cast" and e["source"]==aid for e in a.events_seen.values())
                assert any(e["kind"]=="damage" and e["target"]==bid and e.get("amount",0)>0 for e in b.events_seen.values())
                assert any(e["kind"]=="death" and e["target"]==bid for e in b.events_seen.values())
                print("PASS authoritative cast/damage/death events and unique IDs", flush=True)
            print("PASS PvP projectile, damage, death and leaderboard replicated", flush=True)
            until(a,b,lambda:b.snap["me"]["hp"]==100 and b.snap["me"]["protected"],7)
            print("PASS respawn with full HP and protection", flush=True)
            token = a.welcome["guest_token"]
            before = pos(a.snap["me"])
            a.drop()
            time.sleep(.15)
            a = Client(server, "Player Alpha", 4, token)
            assert a.welcome["id"] == aid
            until(a,b,lambda:a.snap and a.snap["me"]["kills"]==1)
            assert dist(before,pos(a.snap["me"]))<20
            print("PASS reconnect preserves entity, score and position", flush=True)
            bad = Client(server,"Invalid guest",1,"0"*64)
            assert bad.error and bad.error["code"]=="AUTH_INVALID"
            bad.drop()
            print("PASS invalid guest credential rejected", flush=True)
            a.leave();a=None
            b.leave();b=None
            deadline=time.monotonic()+4
            while time.monotonic()<deadline:
                with sqlite3.connect(db) as conn:
                    count=conn.execute("SELECT count(*) FROM game_sessions").fetchone()[0]
                if count==2:
                    break
                time.sleep(.05)
            with sqlite3.connect(db) as conn:
                assert conn.execute("SELECT count(*) FROM users").fetchone()[0]==2
                assert conn.execute("SELECT sum(total_kills),sum(total_deaths) FROM player_stats").fetchone()==(1,1)
                assert conn.execute("SELECT count(*) FROM game_sessions").fetchone()[0]==2
                assert conn.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
                columns={r[1] for r in conn.execute("PRAGMA table_info(game_sessions)")}
                if "balance_json" in columns:
                    metrics=json.loads(conn.execute("SELECT balance_json FROM game_sessions WHERE class_id=4").fetchone()[0])
                    assert metrics["kills_humans"]==1 and metrics["kills_bots"]==0
                    assert metrics["casts"][4]>=metrics["hit_casts"][4]>0
                    assert metrics["damage_to_humans"]>=100
                    print("PASS per-session balance metrics distinguish human PvP and cast hits",flush=True)
                uid=conn.execute("SELECT user_id FROM auth_sessions WHERE token_hash=?",(hashlib.sha256(token.encode()).digest(),)).fetchone()[0]
                assert uid
            print("PASS SQLite persisted both session results and aggregate counters", flush=True)
        finally:
            for c in (a,b):
                if c: c.drop()
            server.close()
        server = Server(db)
        try:
            c = Client(server,"Player Alpha",4,token)
            assert c.welcome and c.welcome["guest_token"]==token
            with sqlite3.connect(db) as conn:
                assert conn.execute("SELECT count(*) FROM users").fetchone()[0]==2
                assert conn.execute("SELECT total_kills FROM player_stats WHERE user_id=?",(uid,)).fetchone()[0]==1
            c.leave()
            print("PASS restart retains guest identity and stats", flush=True)
        finally:
            server.close()


if __name__ == "__main__":
    main()
