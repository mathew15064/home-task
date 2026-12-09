"""V1 integration tests. All servers and databases are disposable."""
import json
import sqlite3
import tempfile
import time
import urllib.request
import urllib.error
from pathlib import Path
from smoke import Server, Client

def query(db, sql, args=()):
    with sqlite3.connect(db) as c:
        return c.execute(sql, args).fetchall()

def wait(pred, seconds=8):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        value=pred()
        if value:
            return value
        time.sleep(.05)
    raise AssertionError("condition timeout")

def http(server, route, token=None):
    req=urllib.request.Request("http://"+server.addr+route,headers={"Authorization":"Bearer "+token} if token else {})
    try:
        with urllib.request.urlopen(req,timeout=3) as r:
            return r.status,r.read()
    except urllib.error.HTTPError as e:
        return e.code,e.read()

def pulse(c):
    c.input()
    c.pump(.08)

def test_rooms(db):
    server=Server(db)
    a=b=c=None
    try:
        a=Client(server,"Private Alpha",mode="private_create",capacity=2,bots=False)
        code=a.welcome["room_code"]
        assert len(code)==6 and a.welcome["capacity"]==2
        b=Client(server,"Private Beta",mode="private_join",code=code.lower())
        assert b.welcome["room"]==a.welcome["room"] and b.welcome["room_code"]==code
        bad=Client(server,"Full Room",mode="private_join",code=code)
        assert bad.error["code"]=="ROOM_FULL";bad.drop()
        missing=Client(server,"Wrong Room",mode="private_join",code="000000")
        assert missing.error["code"]=="ROOM_NOT_FOUND";missing.drop()
        c=Client(server,"Public Guest")
        assert c.welcome["room"]!=a.welcome["room"] and c.welcome["room_code"] is None
        for _ in range(5): pulse(a);pulse(b);pulse(c)
        assert a.snap["owner"]==a.welcome["id"] and b.snap["online"]==2
        token=b.welcome["guest_token"];bid=b.welcome["id"];room=b.welcome["room"]
        b.drop();b=Client(server,"Private Beta",token=token,mode="resume")
        assert b.welcome["room"]==room and b.welcome["id"]==bid
        a_token=a.welcome["guest_token"];a.leave();a=None
        def owner():
            pulse(b)
            return b.snap and b.snap.get("owner")==bid
        wait(owner)
        wait(lambda:query(db,"SELECT count(*) FROM game_sessions")[0][0]==1)
        status,payload=http(server,"/api/me?limit=20&offset=0",a_token)
        assert status==200;data=json.loads(payload)
        assert data["profile"]["name"]=="Private Alpha" and len(data["sessions"])==1 and data["sessions"][0]["private"]
        assert http(server,"/api/me")[0]==401
        assert http(server,"/api/me","0"*64)[0]==401
        assert json.loads(http(server,"/api/me/sessions",token)[1])["sessions"]==[]
        assert json.loads(http(server,"/api/me/sessions?offset=20",a_token)[1])["sessions"]==[]
        print("PASS private room create/join/capacity/isolation/reconnect/owner transfer and authenticated profile pagination",flush=True)
        # Same peer, many failed invite guesses. Limit applies before DB auth.
        limited=False
        for i in range(32):
            bad=Client(server,"Invite Probe",token=c.welcome["guest_token"],mode="private_join",code="000000")
            reason=bad.error["code"];bad.drop()
            if reason=="RATE_LIMIT":limited=True;break
            assert reason=="ROOM_NOT_FOUND"
            pulse(c);pulse(b)
        assert limited
        print("PASS private invite attempt rate limit",flush=True)
        # Test real write lock beyond SQLite busy timeout. Existing session remains pending.
        lock=sqlite3.connect(db,timeout=1);lock.execute("BEGIN IMMEDIATE")
        b.leave();b=None
        try:
            wait(lambda:http(server,"/health/ready")[0]==503,seconds=9)
            assert query(db,"SELECT count(*) FROM game_sessions")[0][0]==1
        finally:
            lock.rollback();lock.close()
        wait(lambda:http(server,"/health/ready")[0]==200,seconds=9)
        wait(lambda:query(db,"SELECT count(*) FROM game_sessions")[0][0]==2)
        print("PASS SQLite busy failure retained pending session, readiness 503 and retry recovered",flush=True)
        # Graceful shutdown while a real client is active.
        pulse(c);server.proc.terminate();assert server.proc.wait(timeout=35)==0
        c.drop();c=None
        assert query(db,"SELECT count(*) FROM game_sessions")[0][0]==3
        assert query(db,"SELECT count(*) FROM session_checkpoints")[0][0]==0
        assert query(db,"PRAGMA integrity_check")==[("ok",)]
        print("PASS SIGTERM with active client finalizes sessions before process exit",flush=True)
    finally:
        for client in (a,b,c):
            if client: client.drop()
        if server.proc.poll() is None:
            server.proc.terminate();server.proc.wait(timeout=35)

def test_recovery(db):
    server=Server(db);a=None
    try:
        a=Client(server,"Checkpoint Guest")
        deadline=time.monotonic()+38
        payload=None
        while time.monotonic()<deadline:
            pulse(a)
            rows=query(db,"SELECT payload FROM session_checkpoints")
            if rows:
                payload=rows[0][0];break
        assert payload
        checkpoint=json.loads(payload);assert checkpoint["ended"]>=checkpoint["started"]
        server.proc.kill();server.proc.wait(timeout=5);a.drop();a=None
        assert query(db,"SELECT count(*) FROM game_sessions")[0][0]==0
        server=Server(db)
        assert query(db,"SELECT count(*) FROM game_sessions")[0][0]==1
        assert query(db,"SELECT count(*) FROM session_checkpoints")[0][0]==0
        # Simulate an old checkpoint replay after final commit; totals must not duplicate.
        server.proc.terminate();server.proc.wait(timeout=5)
        totals=query(db,"SELECT total_kills,total_deaths,total_assists,playtime_seconds FROM player_stats")
        with sqlite3.connect(db) as conn:conn.execute("INSERT INTO session_checkpoints VALUES(?,?)",(checkpoint["key"],payload))
        server=Server(db)
        assert query(db,"SELECT count(*) FROM game_sessions")[0][0]==1
        assert query(db,"SELECT total_kills,total_deaths,total_assists,playtime_seconds FROM player_stats")==totals
        print("PASS real periodic checkpoint, forced process kill, restart recovery, idempotent replay",flush=True)
        backup=db.with_name("restored.db")
        with sqlite3.connect(db) as src,sqlite3.connect(backup) as dst:src.backup(dst)
        assert query(backup,"PRAGMA integrity_check")==[("ok",)]
        assert query(backup,"SELECT count(*) FROM game_sessions")==[(1,)]
        print("PASS SQLite online backup and restore of test database",flush=True)
    finally:
        if a:a.drop()
        if server.proc.poll() is None:server.proc.terminate();server.proc.wait(timeout=35)

def test_migration(db):
    # The existing Batch 4.6 schema, with real-looking aggregate rows but no live data.
    with sqlite3.connect(db) as conn:
        conn.executescript("""
        CREATE TABLE users(id INTEGER PRIMARY KEY,guest_id TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL);
        CREATE TABLE auth_sessions(token_hash BLOB PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
        CREATE TABLE player_profiles(user_id INTEGER PRIMARY KEY REFERENCES users(id),display_name TEXT NOT NULL,class_id INTEGER NOT NULL,color_id INTEGER NOT NULL,updated_at INTEGER NOT NULL);
        CREATE TABLE player_stats(user_id INTEGER PRIMARY KEY REFERENCES users(id),total_kills INTEGER NOT NULL DEFAULT 0,total_deaths INTEGER NOT NULL DEFAULT 0,playtime_seconds INTEGER NOT NULL DEFAULT 0,total_assists INTEGER NOT NULL DEFAULT 0,best_kill_streak INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE game_sessions(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),room_id INTEGER NOT NULL,kills INTEGER NOT NULL,deaths INTEGER NOT NULL,started_at INTEGER NOT NULL,ended_at INTEGER NOT NULL,assists INTEGER NOT NULL DEFAULT 0,best_kill_streak INTEGER NOT NULL DEFAULT 0);
        INSERT INTO users VALUES(1,'fixture',1,100);
        INSERT INTO player_profiles VALUES(1,'Old Player',2,1,100);
        INSERT INTO player_stats VALUES(1,7,3,99,2,4);
        INSERT INTO game_sessions VALUES('old-session',1,1,7,3,1,100,2,4);
        """)
    server=Server(db)
    try:
        assert query(db,"PRAGMA user_version")==[(1,)]
        assert query(db,"SELECT total_kills,total_deaths,total_assists,playtime_seconds FROM player_stats")==[(7,3,2,99)]
        assert query(db,"SELECT kills,deaths,private_room,class_id,balance_json FROM game_sessions")==[(7,3,0,0,'{}')]
        assert query(db,"PRAGMA foreign_key_check")==[]
        print("PASS atomic migration preserves legacy rows and totals",flush=True)
    finally:server.close()

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="arena-v1-") as temp:
        test_migration(Path(temp)/"legacy.db")
        test_rooms(Path(temp)/"rooms.db")
        test_recovery(Path(temp)/"recovery.db")
