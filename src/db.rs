use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::sync::{mpsc, oneshot};

pub struct Identity {
    pub user_id: i64,
    pub token: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Finished {
    pub key: String,
    pub user_id: i64,
    pub room: u32,
    #[serde(default)]
    pub private: bool,
    #[serde(default)]
    pub balance: Balance,
    pub name: String,
    pub class: u8,
    pub color: u8,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub best_streak: u32,
    pub started: i64,
    pub ended: i64,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Balance {
    pub casts: [u64; 17],
    #[serde(default)]
    pub hit_casts: [u64; 17],
    pub damage_events: [u64; 17],
    pub damage_to_humans: u64,
    pub damage_to_bots: u64,
    pub damage_from_humans: u64,
    pub damage_from_bots: u64,
    pub kills_humans: u64,
    pub kills_bots: u64,
    pub completed_life_ticks: u64,
    pub completed_lives: u64,
}
pub enum Request {
    Auth(Option<String>, oneshot::Sender<Result<Identity, String>>),
    Save(Vec<Finished>, oneshot::Sender<Result<(), String>>),
    Checkpoint(Vec<Finished>, oneshot::Sender<Result<(), String>>),
    Profile(
        String,
        usize,
        usize,
        oneshot::Sender<Result<serde_json::Value, String>>,
    ),
}
pub type Db = mpsc::Sender<Request>;
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
pub fn token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
fn hash(s: &str) -> Vec<u8> {
    Sha256::digest(s.as_bytes()).to_vec()
}
pub fn open(path: &Path) -> Result<Db, Box<dyn std::error::Error>> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let mut conn = Connection::open(path)?;
    conn.busy_timeout(Duration::from_secs(5))?;
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version > 1 {
        return Err("Unsupported newer database schema".into());
    }

    conn.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;",
    )?;
    let migration = conn.transaction()?;
    migration.execute_batch("CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, guest_id TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS auth_sessions(token_hash BLOB PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS player_profiles(user_id INTEGER PRIMARY KEY REFERENCES users(id),display_name TEXT NOT NULL,class_id INTEGER NOT NULL,color_id INTEGER NOT NULL,updated_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS player_stats(user_id INTEGER PRIMARY KEY REFERENCES users(id),total_kills INTEGER NOT NULL DEFAULT 0,total_deaths INTEGER NOT NULL DEFAULT 0,playtime_seconds INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS game_sessions(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),room_id INTEGER NOT NULL,kills INTEGER NOT NULL,deaths INTEGER NOT NULL,started_at INTEGER NOT NULL,ended_at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON game_sessions(user_id,ended_at);")?;
    for (table, column) in [
        ("player_stats", "total_assists"),
        ("player_stats", "best_kill_streak"),
        ("game_sessions", "assists"),
        ("game_sessions", "best_kill_streak"),
        ("game_sessions", "private_room"),
    ] {
        let exists: i64 = migration.query_row(
            &format!("SELECT count(*) FROM pragma_table_info('{table}') WHERE name=?1"),
            params![column],
            |r| r.get(0),
        )?;
        if exists == 0 {
            migration.execute_batch(&format!(
                "ALTER TABLE {table} ADD COLUMN {column} INTEGER NOT NULL DEFAULT 0;"
            ))?;
        }
    }
    for (column, definition) in [
        ("class_id", "INTEGER NOT NULL DEFAULT 0"),
        ("balance_json", "TEXT NOT NULL DEFAULT '{}'"),
    ] {
        let exists: i64 = migration.query_row(
            "SELECT count(*) FROM pragma_table_info('game_sessions') WHERE name=?1",
            params![column],
            |r| r.get(0),
        )?;
        if exists == 0 {
            migration.execute_batch(&format!(
                "ALTER TABLE game_sessions ADD COLUMN {column} {definition};"
            ))?;
        }
    }
    migration.execute_batch("CREATE TABLE IF NOT EXISTS session_checkpoints(id TEXT PRIMARY KEY, payload TEXT NOT NULL); PRAGMA user_version=1;")?;
    migration.commit()?;
    let checkpoints: Vec<String> = {
        let mut stmt = conn.prepare("SELECT payload FROM session_checkpoints")?;
        stmt.query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?
    };
    for payload in checkpoints {
        let session: Finished = serde_json::from_str(&payload)?;
        save(&mut conn, &session)?;
    }
    let (tx, mut rx) = mpsc::channel(1024);
    std::thread::Builder::new()
        .name("arena-sqlite".into())
        .spawn(move || {
            while let Some(req) = rx.blocking_recv() {
                match req {
                    Request::Auth(t, reply) => {
                        let _ = reply.send(auth(&mut conn, t));
                    }
                    Request::Save(sessions, reply) => {
                        let result = sessions
                            .iter()
                            .try_for_each(|s| save(&mut conn, s))
                            .map_err(|e| e.to_string());
                        if let Err(e) = &result {
                            eprintln!("SQLite save failed: {e}");
                        }
                        let _ = reply.send(result);
                    }
                    Request::Checkpoint(sessions, reply) => {
                        let result = checkpoint(&mut conn, &sessions).map_err(|e| e.to_string());
                        if let Err(e) = &result {
                            eprintln!("SQLite checkpoint failed: {e}");
                        }
                        let _ = reply.send(result);
                    }
                    Request::Profile(token, limit, offset, reply) => {
                        let _ = reply.send(profile(&conn, &token, limit, offset));
                    }
                }
            }
        })?;
    Ok(tx)
}
fn auth(conn: &mut Connection, existing: Option<String>) -> Result<Identity, String> {
    let t = now();
    let expiry = t + 30 * 86400;
    let tr = conn.transaction().map_err(|e| e.to_string())?;
    let (id, secret) = if let Some(s) = existing {
        if s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("AUTH_INVALID".into());
        }
        let id: Option<i64> = tr
            .query_row(
                "SELECT user_id FROM auth_sessions WHERE token_hash=?1 AND expires_at>?2",
                params![hash(&s), t],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let id = id.ok_or("AUTH_INVALID")?;
        tr.execute(
            "UPDATE auth_sessions SET expires_at=?1 WHERE token_hash=?2",
            params![expiry, hash(&s)],
        )
        .map_err(|e| e.to_string())?;
        tr.execute(
            "UPDATE users SET last_seen_at=?1 WHERE id=?2",
            params![t, id],
        )
        .map_err(|e| e.to_string())?;
        (id, s)
    } else {
        let secret = token()?;
        let public_id = token()?;
        tr.execute(
            "INSERT INTO users(guest_id,created_at,last_seen_at) VALUES(?1,?2,?2)",
            params![public_id, t],
        )
        .map_err(|e| e.to_string())?;
        let id = tr.last_insert_rowid();
        tr.execute("INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at) VALUES(?1,?2,?3,?4)",params![hash(&secret),id,t,expiry]).map_err(|e|e.to_string())?;
        (id, secret)
    };
    tr.commit().map_err(|e| e.to_string())?;
    Ok(Identity {
        user_id: id,
        token: secret,
    })
}
fn save(conn: &mut Connection, s: &Finished) -> rusqlite::Result<()> {
    let tr = conn.transaction()?;
    let balance = serde_json::to_string(&s.balance)
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    let changed = tr.execute(
        "INSERT OR IGNORE INTO game_sessions(id,user_id,room_id,kills,deaths,started_at,ended_at,assists,best_kill_streak,private_room,class_id,balance_json) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
        params![
            s.key, s.user_id, s.room, s.kills, s.deaths, s.started, s.ended,s.assists,s.best_streak,s.private,s.class,balance
        ],
    )?;
    if changed == 1 {
        tr.execute("INSERT INTO player_profiles VALUES(?1,?2,?3,?4,?5) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,class_id=excluded.class_id,color_id=excluded.color_id,updated_at=excluded.updated_at WHERE excluded.updated_at>=player_profiles.updated_at",params![s.user_id,s.name,s.class,s.color,s.ended])?;
        tr.execute("INSERT INTO player_stats(user_id,total_kills,total_deaths,playtime_seconds,total_assists,best_kill_streak) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(user_id) DO UPDATE SET total_kills=total_kills+excluded.total_kills,total_deaths=total_deaths+excluded.total_deaths,playtime_seconds=playtime_seconds+excluded.playtime_seconds,total_assists=total_assists+excluded.total_assists,best_kill_streak=max(best_kill_streak,excluded.best_kill_streak)",params![s.user_id,s.kills,s.deaths,(s.ended-s.started).max(0),s.assists,s.best_streak])?;
    }
    tr.execute(
        "DELETE FROM session_checkpoints WHERE id=?1",
        params![s.key],
    )?;
    tr.commit()
}
fn checkpoint(
    conn: &mut Connection,
    sessions: &[Finished],
) -> Result<(), Box<dyn std::error::Error>> {
    let tr = conn.transaction()?;
    for s in sessions {
        let payload = serde_json::to_string(s)?;
        tr.execute("INSERT INTO session_checkpoints(id,payload) SELECT ?1,?2 WHERE NOT EXISTS(SELECT 1 FROM game_sessions WHERE id=?1) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",params![s.key,payload])?;
    }
    tr.commit()?;
    Ok(())
}
fn profile(
    conn: &Connection,
    token: &str,
    limit: usize,
    offset: usize,
) -> Result<serde_json::Value, String> {
    use serde_json::json;
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("AUTH_INVALID".into());
    }
    let uid: i64 = conn
        .query_row(
            "SELECT user_id FROM auth_sessions WHERE token_hash=?1 AND expires_at>?2",
            params![hash(token), now()],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or("AUTH_INVALID")?;
    let details=conn.query_row("SELECT p.display_name,p.class_id,p.color_id,COALESCE(s.total_kills,0),COALESCE(s.total_deaths,0),COALESCE(s.total_assists,0),COALESCE(s.best_kill_streak,0),COALESCE(s.playtime_seconds,0) FROM users u LEFT JOIN player_profiles p ON p.user_id=u.id LEFT JOIN player_stats s ON s.user_id=u.id WHERE u.id=?1",params![uid],|r|Ok(json!({"name":r.get::<_,Option<String>>(0)?,"class":r.get::<_,Option<u8>>(1)?,"color":r.get::<_,Option<u8>>(2)?,"kills":r.get::<_,i64>(3)?,"deaths":r.get::<_,i64>(4)?,"assists":r.get::<_,i64>(5)?,"best_streak":r.get::<_,i64>(6)?,"playtime_seconds":r.get::<_,i64>(7)?}))).map_err(|e|e.to_string())?;
    let mut stmt=conn.prepare("SELECT room_id,kills,deaths,assists,best_kill_streak,started_at,ended_at,private_room FROM game_sessions WHERE user_id=?1 ORDER BY ended_at DESC,id DESC LIMIT ?2 OFFSET ?3").map_err(|e|e.to_string())?;
    let sessions=stmt.query_map(params![uid,limit as i64,offset as i64],|r|Ok(json!({"room":r.get::<_,u32>(0)?,"kills":r.get::<_,u32>(1)?,"deaths":r.get::<_,u32>(2)?,"assists":r.get::<_,u32>(3)?,"best_streak":r.get::<_,u32>(4)?,"started":r.get::<_,i64>(5)?,"ended":r.get::<_,i64>(6)?,"private":r.get::<_,bool>(7)?}))).map_err(|e|e.to_string())?.collect::<rusqlite::Result<Vec<_>>>().map_err(|e|e.to_string())?;
    Ok(json!({"profile":details,"sessions":sessions,"limit":limit,"offset":offset}))
}
