mod db;
mod game;
use axum::{
    Router,
    extract::{
        ConnectInfo, Query, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::get,
};
use futures_util::{SinkExt, StreamExt};
use game::{Arena, ClientInput, Command, Join, Snapshot};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;
use tokio::sync::{mpsc, oneshot, watch};
static NEXT_CONN: AtomicU64 = AtomicU64::new(1);
type Tx = mpsc::Sender<Command>;
#[derive(Clone)]
struct App {
    tx: Tx,
    db: db::Db,
    ready: Arc<AtomicBool>,
    drain: watch::Receiver<bool>,
    slots: Arc<Semaphore>,
    invite_attempts: Arc<Mutex<HashMap<(IpAddr, bool), (std::time::Instant, u32)>>>,
}
async fn health() -> &'static str {
    "ok"
}
async fn ready(State(app): State<App>) -> impl IntoResponse {
    if app.ready.load(Ordering::Relaxed) && !*app.drain.borrow() && !app.db.is_closed() {
        (StatusCode::OK, "ready")
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "not ready")
    }
}
#[derive(serde::Deserialize)]
struct Page {
    limit: Option<usize>,
    offset: Option<usize>,
}
async fn me(
    State(app): State<App>,
    headers: HeaderMap,
    Query(page): Query<Page>,
) -> impl IntoResponse {
    let response = profile_response(app, headers, page).await;
    ([(axum::http::header::CACHE_CONTROL, "no-store")], response)
}
async fn profile_response(app: App, headers: HeaderMap, page: Page) -> axum::response::Response {
    let Some(token) = headers
        .get("authorization")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .filter(|s| s.len() == 64)
    else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let limit = page.limit.unwrap_or(20).clamp(1, 50);
    let offset = page.offset.unwrap_or(0).min(10000);
    let (tx, rx) = oneshot::channel();
    if app
        .db
        .try_send(db::Request::Profile(token.into(), limit, offset, tx))
        .is_err()
    {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    match tokio::time::timeout(Duration::from_secs(5), rx).await {
        Ok(Ok(Ok(value))) => axum::Json(value).into_response(),
        Ok(Ok(Err(e))) if e == "AUTH_INVALID" => StatusCode::UNAUTHORIZED.into_response(),
        _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}
fn allow_attempt(app: &App, ip: IpAddr, private: bool) -> bool {
    let key = (ip, private);
    let mut attempts = app
        .invite_attempts
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let now = std::time::Instant::now();
    attempts.retain(|_, (at, _)| now.duration_since(*at) < Duration::from_secs(60));
    if attempts.len() >= 4096 && !attempts.contains_key(&key) {
        return false;
    }
    let (_, n) = attempts.entry(key).or_insert((now, 0));
    *n += 1;
    *n <= if private { 30 } else { 360 }
}
async fn index() -> Html<&'static str> {
    Html(include_str!("../web/index.html"))
}
async fn js() -> impl IntoResponse {
    (
        [
            ("content-type", "text/javascript; charset=utf-8"),
            ("cache-control", "no-cache"),
        ],
        include_str!("../web/game.js"),
    )
}
async fn render_js() -> impl IntoResponse {
    (
        [
            ("content-type", "text/javascript; charset=utf-8"),
            ("cache-control", "no-cache"),
        ],
        include_str!("../web/render.js"),
    )
}
async fn effects_js() -> impl IntoResponse {
    (
        [
            ("content-type", "text/javascript; charset=utf-8"),
            ("cache-control", "no-cache"),
        ],
        include_str!("../web/effects.js"),
    )
}
async fn touch_js() -> impl IntoResponse {
    (
        [
            ("content-type", "text/javascript; charset=utf-8"),
            ("cache-control", "no-cache"),
        ],
        include_str!("../web/touch.js"),
    )
}
async fn audio_js() -> impl IntoResponse {
    (
        [
            ("content-type", "text/javascript; charset=utf-8"),
            ("cache-control", "no-cache"),
        ],
        include_str!("../web/audio.js"),
    )
}
async fn css() -> impl IntoResponse {
    (
        [
            ("content-type", "text/css; charset=utf-8"),
            ("cache-control", "no-cache"),
        ],
        include_str!("../web/style.css"),
    )
}
async fn ws(
    State(app): State<App>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    upgrade: WebSocketUpgrade,
) -> impl IntoResponse {
    if let Some(origin) = headers.get("origin") {
        let host = headers
            .get("host")
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");
        let o = origin.to_str().unwrap_or("");
        if host.is_empty() || (o != format!("http://{host}") && o != format!("https://{host}")) {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    if !app.ready.load(Ordering::Relaxed) || *app.drain.borrow() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    let Ok(permit) = app.slots.clone().try_acquire_owned() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    upgrade
        .max_message_size(4096)
        .max_frame_size(4096)
        .on_upgrade(move |s| async move {
            let _permit = permit;
            connection(s, app, peer.ip()).await
        })
        .into_response()
}
async fn connection(mut socket: WebSocket, app: App, peer: IpAddr) {
    let tx = app.tx.clone();
    let db = app.db.clone();
    let mut drain = app.drain.clone();
    if *drain.borrow() {
        return;
    }
    let Ok(Some(Ok(Message::Text(text)))) =
        tokio::time::timeout(Duration::from_secs(8), socket.recv()).await
    else {
        return;
    };
    let Ok(mut join) = serde_json::from_str::<Join>(&text) else {
        return;
    };
    if !join.valid() {
        let _ = socket
            .send(Message::Text(
                r#"{"type":"error","message":"Tên, class hoặc phiên bản không hợp lệ"}"#.into(),
            ))
            .await;
        return;
    }
    if matches!(join.mode.as_str(), "private_join" | "private_create")
        && !allow_attempt(&app, peer, true)
    {
        let _ = socket
            .send(Message::Text(
                r#"{"type":"error","code":"RATE_LIMIT","message":"Thử lại sau một phút"}"#.into(),
            ))
            .await;
        return;
    }
    if join.guest_token.is_none() && !allow_attempt(&app, peer, false) {
        let _ = socket
            .send(Message::Text(
                r#"{"type":"error","code":"RATE_LIMIT","message":"Thử lại sau một phút"}"#.into(),
            ))
            .await;
        return;
    }
    let (auth_reply, auth_rx) = oneshot::channel();
    if db
        .try_send(db::Request::Auth(join.guest_token.take(), auth_reply))
        .is_err()
    {
        return;
    }
    let identity = match tokio::time::timeout(Duration::from_secs(8), auth_rx).await {
        Ok(Ok(Ok(id))) => id,
        Ok(Ok(Err(e))) => {
            let code = if e == "AUTH_INVALID" {
                "AUTH_INVALID"
            } else {
                "DATABASE_ERROR"
            };
            let _=socket.send(Message::Text(serde_json::json!({"type":"error","code":code,"message":"Không xác thực được phiên khách"}).to_string().into())).await;
            return;
        }
        _ => return,
    };
    let compact = join.compact;
    let token = identity.token.clone();
    let conn = NEXT_CONN.fetch_add(1, Ordering::Relaxed);
    let Ok(key) = db::token() else {
        return;
    };
    let (reply, rx) = oneshot::channel();
    let (snap_tx, mut snap_rx) = watch::channel(Arc::new(Snapshot::default()));
    if tx
        .send(Command::Join(join, identity, conn, key, snap_tx, reply))
        .await
        .is_err()
    {
        return;
    }
    let joined = match rx.await {
        Ok(Ok(j)) => j,
        Ok(Err(code)) => {
            let _=socket.send(Message::Text(serde_json::json!({"type":"error","code":code,"guest_token":token,"message":match code{"ROOM_FULL"=>"Phòng đã đầy","ROOM_NOT_FOUND"=>"Không tìm thấy phòng","SESSION_ACTIVE"=>"Hãy rời phòng cũ trước","ROOM_LIMIT"=>"Đã đạt giới hạn phòng","SESSION_EXPIRED"=>"Phiên đã hết hạn",_=>"Không thể vào phòng"}}).to_string().into())).await;
            return;
        }
        _ => return,
    };
    let hello=serde_json::json!({"type":"welcome","id":joined.id,"room":joined.room,"version":1,"events":1,"guest_token":token,"room_code":joined.code,"capacity":joined.capacity}).to_string();
    if socket.send(Message::Text(hello.into())).await.is_err() {
        let _ = tx.send(Command::Leave(conn, false)).await;
        return;
    }
    let (mut sink, mut stream) = socket.split();
    let mut count = 0;
    let mut window = tokio::time::Instant::now();
    let mut last = window;
    let mut timer = tokio::time::interval(Duration::from_secs(2));
    let mut explicit = false;
    let mut previous: Option<Arc<Snapshot>> = None;
    loop {
        tokio::select! {
            _=drain.changed()=>{
                let _=tokio::time::timeout(Duration::from_millis(500),sink.send(Message::Text(r#"{"type":"error","code":"SERVER_DRAINING","message":"Server đang bảo trì"}"#.into()))).await;
                break;
            },
            msg=stream.next()=>{
                let Some(Ok(msg))=msg else{break;};
                match msg {
                    Message::Text(t)=>{
                        let now=tokio::time::Instant::now();
                        if now.duration_since(window)>=Duration::from_secs(1){count=0;window=now;}
                        count+=1;if count>60{break;}
                        if t.as_str()==r#"{"type":"leave"}"#{explicit=true;break;}
                        if let Ok(input)=serde_json::from_str::<ClientInput>(&t) {
                            last=now;
                            if tx.try_send(Command::Input(conn,input)).is_err(){break;}
                        }
                    },
                    Message::Close(_)=>break,
                    _=>{}
                }
            },
            result=snap_rx.changed()=>{
                if result.is_err(){if *drain.borrow(){break;}let _=tokio::time::timeout(Duration::from_millis(500),sink.send(Message::Text(r#"{"type":"error","code":"SESSION_REPLACED","message":"Phiên đang được mở ở tab khác"}"#.into()))).await;break;}
                let snap=snap_rx.borrow_and_update().clone();
                // Compare against the last successfully written snapshot, not the
                // last generated one: watch may skip intermediate snapshots.
                let mut wire=if compact {compact_snapshot(&snap,previous.as_deref())}else{(*snap).clone()};
                // Send a bounded replay window only for ticks not yet written to this socket.
                let after=previous.as_ref().filter(|p|p.room==snap.room).map(|p|p.tick).unwrap_or(snap.tick.saturating_sub(2));
                wire.events.retain(|e|e.tick>after);
                if let Ok(bytes)=serde_json::to_string(&wire) {
                    if !matches!(tokio::time::timeout(Duration::from_millis(500),sink.send(Message::Text(bytes.into()))).await,Ok(Ok(()))){break;}
                    previous=Some(snap);
                }
            },
            _=timer.tick()=>{if last.elapsed()>Duration::from_secs(10){break;}}
        }
    }
    let _ = tx.send(Command::Leave(conn, explicit)).await;
}
fn compact_snapshot(current: &Snapshot, previous: Option<&Snapshot>) -> Snapshot {
    let mut wire = current.clone();
    if let Some(previous) = previous {
        if current.room == previous.room {
            if current.obstacles == previous.obstacles {
                wire.obstacles = None;
            }
            if current.scores == previous.scores {
                wire.scores = None;
            }
        }
    }
    wire
}
#[cfg(test)]
mod wire_tests {
    use super::*;
    #[test]
    fn compact_omits_unchanged_fields_but_keeps_empty_and_first() {
        let first = Snapshot {
            room: 1,
            obstacles: Some(vec![]),
            scores: Some(vec![]),
            ..Default::default()
        };
        assert!(compact_snapshot(&first, None).obstacles.is_some());
        assert!(compact_snapshot(&first, Some(&first)).obstacles.is_none());
        assert!(compact_snapshot(&first, Some(&first)).scores.is_none());
        let other = Snapshot {
            room: 2,
            ..first.clone()
        };
        assert!(compact_snapshot(&other, Some(&first)).scores.is_some());
        let changed = Snapshot {
            obstacles: Some(vec![game::Obstacle {
                id: 1,
                p: game::V { x: 10., y: 20. },
                r: 30.,
                kind: 1,
            }]),
            ..first.clone()
        };
        assert!(compact_snapshot(&changed, Some(&first)).obstacles.is_some());
        assert!(compact_snapshot(&first, Some(&changed)).obstacles.is_some());
    }
}
#[tokio::main]
async fn main() {
    let path = std::env::var("ARENA_DB").unwrap_or_else(|_| "data/game.db".into());
    let database = db::open(std::path::Path::new(&path)).expect("open SQLite");
    let sim_db = database.clone();
    let (tx, mut rx) = mpsc::channel(2048);
    let readiness = Arc::new(AtomicBool::new(true));
    let sim_ready = readiness.clone();
    let (drain_tx, drain_rx) = watch::channel(false);
    let mut sim_drain = drain_rx.clone();
    let simulation = tokio::spawn(async move {
        let mut world = Arena::new();
        let mut tick = tokio::time::interval(Duration::from_nanos(33_333_333));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let profile = std::env::var("ARENA_PROFILE").as_deref() == Ok("1");
        let mut samples = Vec::with_capacity(150);
        loop {
            tokio::select! {
                _=sim_drain.changed()=>{break;}
                _=tick.tick()=>{}
            }
            let started = std::time::Instant::now();
            for _ in 0..512 {
                match rx.try_recv() {
                    Ok(c) => world.command(c),
                    Err(_) => break,
                }
            }
            world.step(&sim_db);
            sim_ready.store(world.ready() && !sim_db.is_closed(), Ordering::Relaxed);
            if profile {
                samples.push(started.elapsed().as_micros() as u64);
                if samples.len() == 150 {
                    samples.sort_unstable();
                    eprintln!(
                        "tick_profile n=150 p95_us={} max_us={}",
                        samples[142], samples[149]
                    );
                    eprintln!(
                        "arena_metrics {} command_queue={}",
                        world.metrics(),
                        rx.len()
                    );
                    samples.clear();
                }
            }
        }
        rx.close();
        world.finish_all();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
        while !world.saved() && tokio::time::Instant::now() < deadline {
            world.drain_tick(&sim_db);
            tokio::time::sleep(Duration::from_millis(33)).await;
        }
        world.saved()
    });
    let app = Router::new()
        .route("/", get(index))
        .route("/game.js", get(js))
        .route("/render.js", get(render_js))
        .route("/effects.js", get(effects_js))
        .route("/audio.js", get(audio_js))
        .route("/touch.js", get(touch_js))
        .route("/style.css", get(css))
        .route("/health/live", get(health))
        .route("/health/ready", get(ready))
        .route("/api/me", get(me))
        .route("/api/me/sessions", get(me))
        .route("/ws/game", get(ws))
        .with_state(App {
            tx,
            db: database,
            ready: readiness.clone(),
            drain: drain_rx.clone(),
            slots: Arc::new(Semaphore::new(512)),
            invite_attempts: Default::default(),
        });
    let bind = std::env::var("ARENA_BIND").unwrap_or_else(|_| "127.0.0.1:8088".into());
    let listener = tokio::net::TcpListener::bind(&bind).await.expect("bind");
    println!(
        "Ancient Arena listening on {}",
        listener.local_addr().expect("local address")
    );
    let mut http_drain = drain_rx;
    let http = tokio::spawn(async move {
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async move {
            let _ = http_drain.changed().await;
        })
        .await
    });
    #[cfg(unix)]
    {
        let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("SIGTERM");
        tokio::select! {_=sigterm.recv()=>{},_=tokio::signal::ctrl_c()=>{}}
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
    readiness.store(false, Ordering::Relaxed);
    let _ = drain_tx.send(true);
    let saved = matches!(
        tokio::time::timeout(Duration::from_secs(32), simulation).await,
        Ok(Ok(true))
    );
    let _ = tokio::time::timeout(Duration::from_secs(2), http).await;
    if !saved {
        eprintln!("Shutdown incomplete: uncommitted session results");
        std::process::exit(1);
    }
    println!("Shutdown complete: all session results acknowledged");
}
