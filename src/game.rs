use crate::db::{Finished, Identity};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::Arc};
use tokio::sync::{oneshot, watch};
pub const SIZE: f32 = 4000.;
const DT: f32 = 1. / 30.;
const R: f32 = 22.;
#[derive(Clone, Copy, Default, Debug, PartialEq, Serialize, Deserialize)]
pub struct V {
    pub x: f32,
    pub y: f32,
}
impl V {
    fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }
    fn add(self, b: Self) -> Self {
        Self::new(self.x + b.x, self.y + b.y)
    }
    fn sub(self, b: Self) -> Self {
        Self::new(self.x - b.x, self.y - b.y)
    }
    fn mul(self, s: f32) -> Self {
        Self::new(self.x * s, self.y * s)
    }
    fn dot(self, b: Self) -> f32 {
        self.x * b.x + self.y * b.y
    }
    fn len(self) -> f32 {
        self.dot(self).sqrt()
    }
    fn unit(self) -> Self {
        let l = self.len();
        if l > 0. { self.mul(1. / l) } else { self }
    }
    fn angle(a: f32) -> Self {
        Self::new(a.cos(), a.sin())
    }
}
#[derive(Deserialize)]
pub struct Join {
    #[serde(rename = "type")]
    pub kind: String,
    pub version: u8,
    pub name: String,
    pub class: u8,
    pub color: u8,
    #[serde(default)]
    pub guest_token: Option<String>,
    #[serde(default)]
    pub compact: bool,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub capacity: Option<usize>,
    #[serde(default)]
    pub bots: bool,
}
impl Join {
    pub fn valid(&self) -> bool {
        let n = self.name.trim();
        self.kind == "join"
            && self.version == 1
            && (1..=4).contains(&self.class)
            && self.color <= 6
            && (3..=20).contains(&n.chars().count())
            && !n.chars().any(char::is_control)
    }
}
#[derive(Deserialize, Debug)]
pub struct ClientInput {
    pub seq: u64,
    pub x: f32,
    pub y: f32,
    pub aim: f32,
    #[serde(default)]
    pub distance: f32,
    #[serde(default)]
    pub cast: u8,
    #[serde(default)]
    pub cast_id: u64,
}
#[derive(Clone, Copy)]
struct Skill {
    damage: u16,
    speed: f32,
    range: f32,
    radius: f32,
    aoe: f32,
    stun: u64,
    slow: u64,
    knock: f32,
    bounce: u8,
    cd: u64,
}
fn skill(id: u8) -> Skill {
    let mut s = Skill {
        damage: 18,
        speed: 1000.,
        range: 750.,
        radius: 8.,
        aoe: 0.,
        stun: 8,
        slow: 0,
        knock: 30.,
        bounce: 0,
        cd: 60,
    };
    match id {
        2 => {
            s.damage = 26;
            s.speed = 800.;
            s.range = 700.;
            s.radius = 10.;
            s.stun = 0;
            s.knock = 110.;
            s.cd = 90;
        }
        3 => {
            s.damage = 22;
            s.speed = 650.;
            s.range = 600.;
            s.radius = 14.;
            s.aoe = 100.;
            s.stun = 12;
            s.knock = 40.;
            s.cd = 105;
        }
        4 => {
            s.damage = 34;
            s.speed = 700.;
            s.range = 900.;
            s.radius = 16.;
            s.stun = 0;
            s.knock = 80.;
            s.bounce = 1;
            s.cd = 120;
        }
        5 => {
            s.damage = 32;
            s.speed = 650.;
            s.range = 650.;
            s.radius = 12.;
            s.aoe = 110.;
            s.stun = 0;
            s.knock = 40.;
        }
        6 => {
            s.damage = 18;
            s.speed = 700.;
            s.range = 650.;
            s.radius = 26.;
            s.stun = 0;
            s.knock = 160.;
        }
        7 => {
            s.damage = 40;
            s.speed = 420.;
            s.range = 550.;
            s.radius = 20.;
            s.stun = 0;
            s.knock = 60.;
        }
        8 => {
            s.damage = 16;
            s.speed = 750.;
            s.range = 650.;
            s.radius = 10.;
            s.stun = 0;
            s.slow = 75;
        }
        9 => {
            s.damage = 24;
            s.speed = 1200.;
            s.range = 800.;
            s.stun = 12;
        }
        10 => {
            s.damage = 20;
            s.speed = 500.;
            s.range = 600.;
            s.radius = 18.;
            s.aoe = 100.;
            s.stun = 0;
            s.knock = 130.;
        }
        12 => {
            s.damage = 0;
            s.speed = 500.;
            s.range = 550.;
            s.radius = 12.;
            s.aoe = 90.;
            s.stun = 0;
            s.knock = 0.;
        }
        13 => {
            s.damage = 38;
            s.speed = 0.;
            s.range = 350.;
            s.radius = 15.;
            s.aoe = 140.;
            s.stun = 0;
            s.knock = 60.;
        }
        16 => {
            s.damage = 20;
            s.speed = 550.;
            s.range = 600.;
            s.radius = 14.;
            s.aoe = 110.;
            s.stun = 0;
            s.knock = -100.;
        }
        _ => {}
    }
    s
}
fn class(id: u8) -> (u16, f32) {
    match id {
        2 => (115, 250.),
        3 => (105, 265.),
        4 => (125, 230.),
        _ => (100, 290.),
    }
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Obstacle {
    pub id: u32,
    pub p: V,
    pub r: f32,
    pub kind: u8,
}
#[derive(Clone, Serialize)]
pub struct Pickup {
    pub id: u32,
    pub p: V,
    pub skill: u8,
    #[serde(skip)]
    expires: u64,
}
#[derive(Clone, Serialize)]
pub struct Shot {
    pub id: u32,
    pub owner: u32,
    pub p: V,
    pub skill: u8,
    v: V,
    #[serde(skip)]
    range: f32,
    #[serde(skip)]
    bounces: u8,
    #[serde(skip_serializing_if = "is_zero")]
    explode_at: u64,
}
#[derive(Clone, Serialize)]
pub struct PlayerView {
    pub id: u32,
    pub name: String,
    pub class: u8,
    pub color: u8,
    pub p: V,
    pub hp: u16,
    pub max_hp: u16,
    pub aim: f32,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub protected: bool,
    pub stunned: bool,
    pub slowed: bool,
    pub shield: u16,
    pub boosted: bool,
    pub poisoned: bool,
    pub bot: bool,
}
struct Player {
    user_id: i64,
    conn: u64,
    session_key: String,
    started: i64,
    disconnected: Option<u64>,
    view: PlayerView,
    input: V,
    seq: u64,
    cast_id: u64,
    last_input: u64,
    ready: u64,
    global: u64,
    stun: u64,
    slow: u64,
    protect: u64,
    respawn: u64,
    pickup: u8,
    casts: Vec<(u8, f32, f32)>,
    shield_until: u64,
    boost_until: u64,
    poison: Option<(u32, u64, u64)>,
    stun_immune_until: u64,
    knock: V,
    reveal_until: u64,
    bot_goal: V,
    damage_sources: BTreeMap<u32, u64>,
    balance: crate::db::Balance,
    life_started: u64,
    streak: u32,
    best_streak: u32,
    reached_tick: u64,

    tx: watch::Sender<Arc<Snapshot>>,
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Score {
    pub id: u32,
    pub name: String,
    pub class: u8,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    #[serde(skip)]
    reached_tick: u64,
    pub bot: bool,
}
fn is_zero(v: &u64) -> bool {
    *v == 0
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EventKind {
    Cast,
    Reject,
    Impact,
    Damage,
    Heal,
    Shield,
    Boost,
    Pickup,
    Death,
    Respawn,
}
#[derive(Clone, Serialize)]
pub struct CombatEvent {
    pub id: u32,
    pub tick: u64,
    pub kind: EventKind,
    pub source: u32,
    pub target: u32,
    pub skill: u8,
    pub p: V,
    #[serde(skip_serializing_if = "is_zero")]
    pub amount: u64,
    #[serde(skip_serializing_if = "is_zero")]
    pub absorbed: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<&'static str>,
    #[serde(skip)]
    concealment: Option<(V, f32)>,
    #[serde(skip)]
    revealed_at_emit: bool,
}
impl CombatEvent {
    fn new(kind: EventKind, source: u32, target: u32, skill: u8, p: V) -> Self {
        Self {
            id: 0,
            tick: 0,
            kind,
            source,
            target,
            skill,
            p,
            amount: 0,
            absorbed: 0,
            reason: None,
            concealment: None,
            revealed_at_emit: false,
        }
    }
}
#[derive(Clone, Serialize)]
pub struct Hit {
    pub id: u32,
    pub p: V,
    pub damage: u16,
    pub skill: u8,
}
#[derive(Default, Clone, Serialize)]
pub struct Snapshot {
    pub room: u32,
    pub tick: u64,
    pub me: Option<PlayerView>,
    pub ack: u64,
    pub pickup: u8,
    pub cooldown: u64,
    pub respawn: u64,
    pub players: Vec<PlayerView>,
    pub shots: Vec<Shot>,
    pub pickups: Vec<Pickup>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub obstacles: Option<Vec<Obstacle>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scores: Option<Vec<Score>>,
    pub hits: Vec<Hit>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub events: Vec<CombatEvent>,
    pub online: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner: Option<u32>,
}
pub struct Joined {
    pub id: u32,
    pub room: u32,
    pub code: Option<String>,
    pub capacity: usize,
}
pub enum Command {
    Join(
        Join,
        Identity,
        u64,
        String,
        watch::Sender<Arc<Snapshot>>,
        oneshot::Sender<Result<Joined, &'static str>>,
    ),
    Input(u64, ClientInput),
    Leave(u64, bool),
}
pub struct World {
    pub tick: u64,
    room: u32,
    invite: Option<String>,
    capacity: usize,
    private_bots: bool,
    finished: Vec<Finished>,
    next: u32,
    rng: u64,
    players: BTreeMap<u32, Player>,
    shots: Vec<Shot>,
    pickups: Vec<Pickup>,
    obstacles: Vec<Obstacle>,
    hits: Vec<Hit>,
    events: std::collections::VecDeque<CombatEvent>,
    replacement: Vec<u64>,
}
impl World {
    pub fn new() -> Self {
        let mut w = Self {
            tick: 0,
            room: 1,
            invite: None,
            capacity: 30,
            private_bots: false,
            finished: vec![],
            next: 1,
            rng: 0x2c67af1313,
            players: BTreeMap::new(),
            shots: vec![],
            pickups: vec![],
            obstacles: vec![],
            hits: vec![],
            events: Default::default(),
            replacement: vec![],
        };
        for i in 0..105 {
            let p = V::new(100. + w.rand() * 3800., 100. + w.rand() * 3800.);
            let r = if i % 5 == 0 {
                44.
            } else {
                28. + w.rand() * 13.
            };
            if w.obstacles.iter().all(|o| o.p.sub(p).len() > o.r + r + 75.) {
                let id = w.id();
                w.obstacles.push(Obstacle {
                    id,
                    p,
                    r,
                    kind: if i % 5 == 0 {
                        2
                    } else if i % 3 == 0 {
                        1
                    } else {
                        0
                    },
                });
            }
        }
        for _ in 0..60 {
            let p = V::new(70. + w.rand() * 3860., 70. + w.rand() * 3860.);
            if w.clear(p, 48.) && w.obstacles.iter().all(|o| o.p.sub(p).len() > o.r + 60.) {
                let id = w.id();
                w.obstacles.push(Obstacle {
                    id,
                    p,
                    r: 48.,
                    kind: 3,
                });
            }
        }
        // Place four fountains in separate quadrants, keeping existing scenery.
        // Kind 4 is solid just like stone; all collision paths already exclude
        // only kind 3 (concealment bushes).
        const FOUNTAIN_R: f32 = 72.;
        for anchor in [
            V::new(1050., 1650.),
            V::new(3050., 1050.),
            V::new(950., 3050.),
            V::new(3050., 3050.),
        ] {
            let mut candidates = Vec::new();
            for dx in -4..=4 {
                for dy in -4..=4 {
                    let p = anchor.add(V::new(dx as f32 * 100., dy as f32 * 100.));
                    candidates.push(p);
                }
            }
            candidates.sort_by(|a, b| a.sub(anchor).len().total_cmp(&b.sub(anchor).len()));
            if let Some(p) = candidates.into_iter().find(|p| {
                w.clear(*p, FOUNTAIN_R + 100.)
                    && w.obstacles
                        .iter()
                        .all(|o| o.p.sub(*p).len() >= FOUNTAIN_R + o.r + 100.)
            }) {
                let id = w.id();
                w.obstacles.push(Obstacle {
                    id,
                    p,
                    r: FOUNTAIN_R,
                    kind: 4,
                });
            }
        }
        for _ in 0..40 {
            w.spawn_pickup();
        }
        w
    }
    fn id(&mut self) -> u32 {
        let id = self.next;
        self.next = self.next.checked_add(1).expect("entity id exhausted");
        id
    }
    fn emit(&mut self, mut e: CombatEvent) {
        e.id = self.id();
        e.tick = self.tick;
        // Static map lookup once per event, not once per viewer and snapshot.
        e.concealment = self
            .obstacles
            .iter()
            .find(|o| {
                let d = e.p.sub(o.p);
                o.kind == 3 && d.dot(d) < o.r * o.r
            })
            .map(|o| (o.p, o.r));
        e.revealed_at_emit = e.target != 0
            && self
                .players
                .get(&e.target)
                .is_some_and(|p| p.reveal_until > self.tick);
        if self.events.len() >= 256 {
            self.events.pop_front();
        }
        self.events.push_back(e);
    }
    fn rand(&mut self) -> f32 {
        self.rng ^= self.rng << 13;
        self.rng ^= self.rng >> 7;
        self.rng ^= self.rng << 17;
        (self.rng >> 40) as f32 / 16777216.
    }
    fn clear(&self, p: V, r: f32) -> bool {
        p.x >= r
            && p.y >= r
            && p.x <= SIZE - r
            && p.y <= SIZE - r
            && self
                .obstacles
                .iter()
                .all(|o| o.kind == 3 || p.sub(o.p).len() >= r + o.r)
    }
    fn spawn(&mut self) -> V {
        let mut best = V::new(SIZE / 2., SIZE / 2.);
        let mut score = -1.;
        for _ in 0..128 {
            let p = V::new(80. + self.rand() * 3840., 80. + self.rand() * 3840.);
            if !self.clear(p, R + 4.) {
                continue;
            }
            let d = self
                .players
                .values()
                .filter(|a| a.view.hp > 0)
                .map(|a| a.view.p.sub(p).len())
                .fold(10000., f32::min);
            if d > score {
                best = p;
                score = d;
            }
            if d >= 350. && (d <= 850. || self.players.is_empty()) {
                return p;
            }
        }
        best
    }
    fn spawn_pickup(&mut self) {
        for _ in 0..100 {
            let p = V::new(65. + self.rand() * 3870., 65. + self.rand() * 3870.);
            if self.clear(p, 18.) && self.pickups.iter().all(|a| a.p.sub(p).len() > 50.) {
                let id = self.id();
                let roll = self.rand();
                let choices = if roll < 0.6 {
                    &[5, 7, 8, 11][..]
                } else if roll < 0.9 {
                    &[6, 9, 10, 15][..]
                } else {
                    &[12, 13, 14, 16][..]
                };
                let skill = choices[(self.rand() * choices.len() as f32) as usize];
                self.pickups.push(Pickup {
                    id,
                    p,
                    skill,
                    expires: self.tick + 2700,
                });
                return;
            }
        }
    }
    fn join(
        &mut self,
        j: Join,
        identity: Identity,
        conn: u64,
        key: String,
        tx: watch::Sender<Arc<Snapshot>>,
    ) -> Result<u32, ()> {
        if let Some(p) = self
            .players
            .values_mut()
            .find(|p| p.user_id == identity.user_id)
        {
            p.conn = conn;
            p.disconnected = None;
            p.seq = 0;
            p.cast_id = 0;
            p.input = V::default();
            p.casts.clear();
            p.last_input = self.tick;
            p.tx = tx;
            return Ok(p.view.id);
        }
        if self.players.len() >= self.capacity || !j.valid() {
            return Err(());
        }
        let id = self.id();
        let p = self.spawn();
        let (hp, _) = class(j.class);
        let view = PlayerView {
            id,
            name: j.name.trim().into(),
            class: j.class,
            color: j.color,
            p,
            hp,
            max_hp: hp,
            aim: 0.,
            kills: 0,
            deaths: 0,
            assists: 0,
            protected: true,
            stunned: false,
            slowed: false,
            shield: 0,
            boosted: false,
            poisoned: false,
            bot: identity.user_id < 0,
        };
        self.players.insert(
            id,
            Player {
                user_id: identity.user_id,
                conn,
                session_key: key,
                started: crate::db::now(),
                disconnected: None,
                view,
                input: V::default(),
                seq: 0,
                cast_id: 0,
                last_input: self.tick,
                ready: 0,
                global: 0,
                stun: 0,
                slow: 0,
                protect: self.tick + 90,
                respawn: 0,
                pickup: 0,
                casts: vec![],
                shield_until: 0,
                boost_until: 0,
                poison: None,
                stun_immune_until: 0,
                knock: V::default(),
                reveal_until: 0,
                bot_goal: p,
                damage_sources: Default::default(),
                balance: Default::default(),
                life_started: self.tick,
                streak: 0,
                best_streak: 0,
                reached_tick: self.tick,
                tx,
            },
        );
        Ok(id)
    }
    fn session(&self, p: &Player) -> Finished {
        Finished {
            key: p.session_key.clone(),
            user_id: p.user_id,
            room: self.room,
            private: self.invite.is_some(),
            balance: p.balance.clone(),
            name: p.view.name.clone(),
            class: p.view.class,
            color: p.view.color,
            kills: p.view.kills,
            deaths: p.view.deaths,
            assists: p.view.assists,
            best_streak: p.best_streak,
            started: p.started,
            ended: crate::db::now(),
        }
    }
    fn finish(&mut self, id: u32) {
        if let Some(p) = self.players.remove(&id) {
            if !p.view.bot {
                self.finished.push(self.session(&p));
            }
        }
    }
    fn disconnect(&mut self, conn: u64, explicit: bool) {
        if let Some(id) = self
            .players
            .values()
            .find(|p| p.conn == conn && p.disconnected.is_none())
            .map(|p| p.view.id)
        {
            if explicit {
                self.finish(id);
            } else if let Some(p) = self.players.get_mut(&id) {
                p.disconnected = Some(self.tick + 450);
                p.input = V::default();
                p.casts.clear();
            }
        }
    }
    fn input(&mut self, conn: u64, i: ClientInput) {
        if !i.x.is_finite() || !i.y.is_finite() || !i.aim.is_finite() || !i.distance.is_finite() {
            return;
        }
        if let Some(p) = self
            .players
            .values_mut()
            .find(|p| p.conn == conn && p.disconnected.is_none())
        {
            if i.seq <= p.seq {
                return;
            }
            p.seq = i.seq;
            p.last_input = self.tick;
            p.view.aim = i.aim.rem_euclid(std::f32::consts::TAU);
            let v = V::new(i.x.clamp(-1., 1.), i.y.clamp(-1., 1.));
            p.input = if v.len() > 1. { v.unit() } else { v };
            if (i.cast == 1 || i.cast == 2) && i.cast_id > p.cast_id {
                p.cast_id = i.cast_id;
                if p.casts.len() < 4 {
                    p.casts
                        .push((i.cast, p.view.aim, i.distance.clamp(0., 350.)));
                }
            }
        }
    }
    pub fn step(&mut self) {
        self.tick += 1;
        while self
            .events
            .front()
            .is_some_and(|e| self.tick.saturating_sub(e.tick) > 12)
        {
            self.events.pop_front();
        }
        let mut events = Vec::new();
        let expired: Vec<_> = self
            .players
            .iter()
            .filter(|(_, p)| p.disconnected.is_some_and(|t| t <= self.tick))
            .map(|(id, _)| *id)
            .collect();
        for id in expired {
            self.finish(id);
        }
        let resp: Vec<_> = self
            .players
            .iter()
            .filter(|(_, p)| p.view.hp == 0 && p.respawn <= self.tick && p.disconnected.is_none())
            .map(|(id, _)| *id)
            .collect();
        for id in resp {
            let pos = self.spawn();
            let p = self.players.get_mut(&id).unwrap();
            p.view.p = pos;
            p.view.hp = p.view.max_hp;
            p.life_started = self.tick;
            p.protect = self.tick + 90;
            p.stun = 0;
            p.slow = 0;
            p.ready = 0;
            p.global = 0;
            p.pickup = 0;
            p.input = V::default();
            p.casts.clear();
            p.view.shield = 0;
            p.shield_until = 0;
            p.boost_until = 0;
            p.poison = None;
            p.knock = V::default();
            p.stun_immune_until = 0;
            p.reveal_until = 0;
            events.push(CombatEvent::new(EventKind::Respawn, id, id, 0, pos));
        }
        let mut poison_hits = vec![];
        for p in self.players.values_mut() {
            if self.tick >= p.shield_until {
                p.view.shield = 0;
            }
            if let Some((owner, next, end)) = p.poison {
                if self.tick >= next && next <= end && p.view.hp > 0 {
                    poison_hits.push((owner, p.view.id, p.view.p));
                    p.poison = if next + 30 <= end {
                        Some((owner, next + 30, end))
                    } else {
                        None
                    };
                }
            }
        }
        for (owner, id, pos) in poison_hits {
            self.damage_amount(owner, id, 12, pos, V::default(), 6, false);
        }
        let obs = &self.obstacles;
        for p in self.players.values_mut() {
            p.view.protected = self.tick < p.protect;
            p.view.stunned = self.tick < p.stun;
            p.view.slowed = self.tick < p.slow;
            if self.tick >= p.shield_until {
                p.view.shield = 0;
            }
            p.view.boosted = self.tick < p.boost_until;
            p.view.poisoned = p.poison.is_some();
            if p.view.hp == 0 {
                continue;
            }
            let speed = class(p.view.class).1
                * if p.view.slowed { 0.65 } else { 1. }
                * if p.view.boosted { 1.3 } else { 1. };
            let d = if p.view.stunned || self.tick.saturating_sub(p.last_input) > 7 {
                V::default()
            } else {
                p.input.mul(speed * DT)
            };
            let knock = p.knock.mul(0.32);
            p.knock = p.knock.sub(knock);
            if p.knock.len() < 0.25 {
                p.knock = V::default();
            }
            p.view.p = move_circle(p.view.p, d.add(knock), obs);
        }
        let mut collected = vec![];
        for item in &self.pickups {
            if item.expires <= self.tick {
                collected.push(item.id);
                continue;
            }
            let candidate = self
                .players
                .iter()
                .filter(|(_, p)| p.view.hp > 0 && p.pickup == 0 && p.view.p.sub(item.p).len() < 42.)
                .min_by(|a, b| {
                    a.1.view
                        .p
                        .sub(item.p)
                        .len()
                        .total_cmp(&b.1.view.p.sub(item.p).len())
                })
                .map(|(id, _)| *id);
            if let Some(id) = candidate {
                self.players.get_mut(&id).unwrap().pickup = item.skill;
                events.push(CombatEvent::new(
                    EventKind::Pickup,
                    id,
                    id,
                    item.skill,
                    item.p,
                ));
                collected.push(item.id);
            }
        }
        self.pickups.retain(|p| !collected.contains(&p.id));
        for _ in collected {
            let delay = 240 + (self.rand() * 211.) as u64;
            self.replacement.push(self.tick + delay);
        }
        let mut new = vec![];
        for p in self.players.values_mut() {
            for (slot, aim, distance) in std::mem::take(&mut p.casts) {
                let sid = if slot == 2 { p.view.class } else { p.pickup };
                let rejection = if p.view.hp == 0 {
                    Some("dead")
                } else if self.tick < p.stun {
                    Some("stunned")
                } else if self.tick < p.global {
                    Some("busy")
                } else if slot == 2 && self.tick < p.ready {
                    Some("cooldown")
                } else if sid == 0 {
                    Some("empty")
                } else if sid == 11 && p.view.hp == p.view.max_hp {
                    Some("full_hp")
                } else if ![11, 14, 15].contains(&sid) && self.shots.len() + new.len() >= 512 {
                    Some("capacity")
                } else {
                    None
                };
                if let Some(reason) = rejection {
                    // Bot rejection is not useful to any client.
                    if !p.view.bot {
                        let mut e = CombatEvent::new(
                            EventKind::Reject,
                            p.view.id,
                            p.view.id,
                            sid,
                            p.view.p,
                        );
                        e.reason = Some(reason);
                        events.push(e);
                    }
                    continue;
                }
                let pid = p.view.id;
                if !p.view.bot {
                    p.balance.casts[sid as usize] += 1;
                }
                events.push(CombatEvent::new(EventKind::Cast, pid, pid, sid, p.view.p));
                if sid == 11 {
                    let before = p.view.hp;
                    p.view.hp = (p.view.hp + 30).min(p.view.max_hp);
                    p.pickup = 0;
                    p.global = self.tick + 3;
                    let mut e = CombatEvent::new(EventKind::Heal, pid, pid, sid, p.view.p);
                    e.amount = (p.view.hp - before) as u64;
                    events.push(e);
                    continue;
                }
                if sid == 14 {
                    p.view.shield = p.view.shield.max(35);
                    p.shield_until = self.tick + 150;
                    p.pickup = 0;
                    p.global = self.tick + 3;
                    let mut e = CombatEvent::new(EventKind::Shield, pid, pid, sid, p.view.p);
                    e.amount = p.view.shield as u64;
                    events.push(e);
                    continue;
                }
                if sid == 15 {
                    p.boost_until = self.tick + 120;
                    p.pickup = 0;
                    p.global = self.tick + 3;
                    events.push(CombatEvent::new(EventKind::Boost, pid, pid, sid, p.view.p));
                    continue;
                }
                let s = skill(sid);
                if slot == 2 {
                    p.ready = self.tick + s.cd;
                } else {
                    p.pickup = 0;
                }
                p.global = self.tick + 3;
                p.protect = 0;
                p.view.protected = false;
                p.reveal_until = self.tick + 60;
                let dir = V::angle(aim);
                let mut origin = p.view.p;
                if sid == 13 {
                    let end = origin.add(dir.mul(distance));
                    let t = self
                        .obstacles
                        .iter()
                        .filter(|o| o.kind != 3)
                        .filter_map(|o| segment(origin, end, o.p, o.r + 15.))
                        .fold(1., f32::min);
                    origin = origin.add(dir.mul((distance * t - 0.1).max(0.)));
                    origin.x = origin.x.clamp(15., SIZE - 15.);
                    origin.y = origin.y.clamp(15., SIZE - 15.);
                }
                new.push(Shot {
                    id: 0,
                    owner: p.view.id,
                    p: origin,
                    v: dir.mul(s.speed),
                    skill: sid,
                    range: s.range,
                    bounces: s.bounce,
                    explode_at: if sid == 13 { self.tick + 36 } else { 0 },
                });
            }
        }
        for e in events {
            self.emit(e);
        }
        for mut s in new {
            if self.shots.len() < 512 {
                s.id = self.id();
                self.shots.push(s);
            }
        }
        for mut shot in std::mem::take(&mut self.shots) {
            let spec = skill(shot.skill);
            if shot.explode_at > 0 {
                if self.tick >= shot.explode_at {
                    self.explode(shot.owner, shot.skill, shot.p);
                } else {
                    self.shots.push(shot);
                }
                continue;
            }
            let start = shot.p;
            let delta = shot.v.unit().mul((shot.v.len() * DT).min(shot.range));
            let end = start.add(delta);
            let mut t = 1.001;
            let mut target = None;
            let mut wall = None;
            for (i, o) in self.obstacles.iter().enumerate() {
                if o.kind == 3 {
                    continue;
                }
                if let Some(f) = segment(start, end, o.p, o.r + spec.radius) {
                    if f < t {
                        t = f;
                        wall = Some(i);
                    }
                }
            }
            for (id, p) in &self.players {
                if *id == shot.owner || p.view.hp == 0 || self.tick < p.protect {
                    continue;
                }
                if let Some(f) = segment(start, end, p.view.p, R + spec.radius) {
                    if f < t {
                        t = f;
                        target = Some(*id);
                        wall = None;
                    }
                }
            }
            if end.x < spec.radius
                || end.x > SIZE - spec.radius
                || end.y < spec.radius
                || end.y > SIZE - spec.radius
            {
                let mut bt = 1.;
                let mut normal = V::default();
                for (a, d, n) in [
                    (start.x, delta.x, V::new(1., 0.)),
                    (start.y, delta.y, V::new(0., 1.)),
                ] {
                    if d != 0. {
                        let bound = if d > 0. {
                            SIZE - spec.radius
                        } else {
                            spec.radius
                        };
                        let f = (bound - a) / d;
                        if f >= 0. && f < bt {
                            bt = f;
                            normal = n;
                        }
                    }
                }
                if bt < t {
                    if spec.aoe == 0.0 || shot.bounces > 0 {
                        self.emit(CombatEvent::new(
                            EventKind::Impact,
                            shot.owner,
                            0,
                            shot.skill,
                            start.add(delta.mul(bt)),
                        ));
                    }
                    if shot.bounces > 0 {
                        shot.bounces -= 1;
                        shot.p = start.add(delta.mul(bt)).sub(shot.v.unit().mul(0.05));
                        shot.v = shot.v.sub(normal.mul(2. * shot.v.dot(normal)));
                        shot.range -= delta.len() * bt;
                        self.shots.push(shot);
                    } else if spec.aoe > 0. {
                        self.explode(shot.owner, shot.skill, start.add(delta.mul(bt)));
                    }
                    continue;
                }
            }
            if t <= 1. {
                let pos = start.add(delta.mul(t));
                if spec.aoe == 0.0 || (wall.is_some() && shot.bounces > 0) {
                    self.emit(CombatEvent::new(
                        EventKind::Impact,
                        shot.owner,
                        0,
                        shot.skill,
                        pos,
                    ));
                }
                if let Some(id) = target {
                    if spec.aoe > 0. {
                        self.explode(shot.owner, shot.skill, pos);
                    } else {
                        self.record_hit_cast(shot.owner, shot.skill);
                        self.damage(shot.owner, id, shot.skill, pos, shot.v.unit());
                    }
                } else if let Some(i) = wall {
                    if shot.bounces > 0 {
                        let n = pos.sub(self.obstacles[i].p).unit();
                        if n.len() > 0. {
                            shot.bounces -= 1;
                            shot.p = pos.add(n.mul(0.1));
                            shot.v = shot.v.sub(n.mul(2. * shot.v.dot(n)));
                            shot.range -= delta.len() * t;
                            self.shots.push(shot);
                        }
                    } else if spec.aoe > 0. {
                        self.explode(shot.owner, shot.skill, pos);
                    }
                }
            } else {
                shot.p = end;
                shot.range -= delta.len();
                if shot.range > 0.01 {
                    self.shots.push(shot);
                } else if spec.aoe > 0. {
                    self.explode(shot.owner, shot.skill, end);
                }
            }
        }
        for p in self.players.values_mut() {
            p.view.stunned = self.tick < p.stun;
            p.view.slowed = self.tick < p.slow;
            p.view.poisoned = p.poison.is_some();
            p.view.boosted = self.tick < p.boost_until;
        }
        let due = self.replacement.iter().filter(|t| **t <= self.tick).count();
        self.replacement.retain(|t| *t > self.tick);
        for _ in 0..due {
            self.spawn_pickup();
        }
    }
    fn record_hit_cast(&mut self, owner: u32, sid: u8) {
        if let Some(p) = self.players.get_mut(&owner) {
            if !p.view.bot {
                p.balance.hit_casts[sid as usize] += 1;
            }
        }
    }
    fn explode(&mut self, owner: u32, sid: u8, pos: V) {
        self.emit(CombatEvent::new(EventKind::Impact, owner, 0, sid, pos));
        let s = skill(sid);
        let ids: Vec<_> = self
            .players
            .iter()
            .filter(|(id, p)| {
                **id != owner
                    && p.view.hp > 0
                    && p.view.p.sub(pos).len() <= s.aoe + R
                    && self
                        .obstacles
                        .iter()
                        .all(|o| o.kind == 3 || segment(pos, p.view.p, o.p, o.r).is_none())
            })
            .map(|(id, p)| (*id, p.view.p.sub(pos).unit()))
            .collect();
        if ids.iter().any(|(id, _)| {
            self.players
                .get(id)
                .is_some_and(|p| p.view.hp > 0 && self.tick >= p.protect)
        }) {
            self.record_hit_cast(owner, sid);
        }
        for (id, dir) in ids {
            self.damage(owner, id, sid, pos, dir);
        }
    }
    fn damage(&mut self, owner: u32, id: u32, sid: u8, pos: V, dir: V) {
        self.damage_amount(owner, id, sid, pos, dir, skill(sid).damage, true);
    }
    fn damage_amount(
        &mut self,
        owner: u32,
        id: u32,
        sid: u8,
        pos: V,
        dir: V,
        amount: u16,
        apply: bool,
    ) {
        let s = skill(sid);
        let mut died = false;
        let mut hit = None;
        let mut feedback = None;
        let mut assists = Vec::new();
        let attacker_bot = self.players.get(&owner).map(|p| p.view.bot);
        let mut victim_bot = false;
        if let Some(p) = self.players.get_mut(&id) {
            if p.view.hp == 0 || self.tick < p.protect {
                return;
            }
            let absorbed = amount.min(p.view.shield);
            p.view.shield -= absorbed;
            let damage = (amount - absorbed).min(p.view.hp);
            p.view.hp -= damage;
            victim_bot = p.view.bot;
            if !p.view.bot {
                match attacker_bot {
                    Some(true) => p.balance.damage_from_bots += damage as u64,
                    Some(false) => p.balance.damage_from_humans += damage as u64,
                    None => {}
                }
            }
            feedback = Some((p.view.p, damage, absorbed));
            if damage > 0 {
                hit = Some((p.view.p, damage));
                p.damage_sources
                    .retain(|_, tick| self.tick.saturating_sub(*tick) <= 300);
                p.damage_sources.insert(owner, self.tick);
            }
            p.reveal_until = self.tick + 60;
            if p.view.hp == 0 {
                p.view.deaths += 1;
                p.balance.completed_life_ticks += self.tick.saturating_sub(p.life_started);
                p.balance.completed_lives += 1;
                p.streak = 0;
                assists.extend(
                    p.damage_sources
                        .iter()
                        .filter(|(source, tick)| {
                            **source != owner
                                && **source != id
                                && self.tick.saturating_sub(**tick) <= 300
                        })
                        .map(|(source, _)| *source),
                );
                p.damage_sources.clear();
                p.respawn = self.tick + 150;
                p.pickup = 0;
                p.casts.clear();
                p.input = V::default();
                p.poison = None;
                p.knock = V::default();
                p.view.shield = 0;
                p.shield_until = 0;
                p.boost_until = 0;
                p.stun = 0;
                p.slow = 0;
                died = true;
            } else if apply {
                if sid == 12 {
                    p.poison = Some((owner, self.tick + 30, self.tick + 120));
                }
                if s.stun > 0 && self.tick >= p.stun_immune_until {
                    p.stun = self.tick + s.stun;
                    p.stun_immune_until = p.stun + 23;
                }
                p.slow = p.slow.max(self.tick + s.slow);
                let k = p.knock.add(dir.mul(s.knock));
                p.knock = if k.len() > 200. {
                    k.unit().mul(200.)
                } else {
                    k
                };
            }
        }
        if died {
            if let Some(p) = self.players.get_mut(&owner) {
                p.view.kills += 1;
                if !p.view.bot {
                    if victim_bot {
                        p.balance.kills_bots += 1;
                    } else {
                        p.balance.kills_humans += 1;
                    }
                }
                p.streak += 1;
                p.best_streak = p.best_streak.max(p.streak);
                p.reached_tick = self.tick;
            }
            for source in assists {
                if let Some(p) = self.players.get_mut(&source) {
                    p.view.assists += 1;
                }
            }
        }
        if let Some((at, damage, absorbed)) = feedback {
            if damage > 0 {
                if let Some(p) = self.players.get_mut(&owner) {
                    if !p.view.bot {
                        p.balance.damage_events[sid as usize] += 1;
                        if victim_bot {
                            p.balance.damage_to_bots += damage as u64;
                        } else {
                            p.balance.damage_to_humans += damage as u64;
                        }
                    }
                }
            }
            if damage > 0 || absorbed > 0 {
                let mut e = CombatEvent::new(EventKind::Damage, owner, id, sid, at);
                e.amount = damage as u64;
                e.absorbed = absorbed as u64;
                self.emit(e);
            }
            if died {
                self.emit(CombatEvent::new(EventKind::Death, owner, id, sid, at));
            }
        }
        if let Some((at, damage)) = hit {
            let id = self.id();
            self.hits.push(Hit {
                id,
                p: if at.x.is_finite() { at } else { pos },
                damage,
                skill: sid,
            });
        }
    }
    fn maintain_bots(&mut self, target: usize) {
        let humans = self.players.values().filter(|p| !p.view.bot).count();
        let desired = if humans == 0 {
            0
        } else {
            target.saturating_sub(humans)
        };
        let bots: Vec<_> = self
            .players
            .values()
            .filter(|p| p.view.bot)
            .map(|p| p.view.id)
            .collect();
        if bots.len() > desired {
            let mut remaining = bots.len() - desired;
            for id in &bots {
                if remaining == 0 {
                    break;
                }
                let bot = &self.players[id];
                if humans == 0
                    || bot.view.hp == 0
                    || self
                        .players
                        .values()
                        .filter(|p| !p.view.bot && p.view.hp > 0)
                        .all(|p| p.view.p.sub(bot.view.p).len() > 900.)
                {
                    self.finish(*id);
                    remaining -= 1;
                }
            }
        }
        for _ in bots.len()..desired {
            if self.players.len() >= self.capacity {
                break;
            }
            let bot_id = -(self.next as i64);
            let class = 1 + (self.rand() * 4.) as u8;
            let color = (self.rand() * 7.) as u8;
            let names = [
                "Thor", "Caesar", "Anubis", "Zeus", "Loki", "Horus", "Odin", "Ares", "Hera", "Ra",
            ];
            let name = format!("{} [Bot]", names[(self.rand() * 10.) as usize]);
            let (tx, _) = watch::channel(Arc::new(Snapshot::default()));
            let _ = self.join(
                Join {
                    kind: "join".into(),
                    version: 1,
                    name,
                    class,
                    color,
                    guest_token: None,
                    compact: false,
                    mode: String::new(),
                    code: String::new(),
                    capacity: None,
                    bots: false,
                },
                Identity {
                    user_id: bot_id,
                    token: String::new(),
                },
                0,
                String::new(),
                tx,
            );
        }
    }
    fn bot_step(&mut self) {
        let ids: Vec<_> = self
            .players
            .values()
            .filter(|p| p.view.bot && p.view.hp > 0)
            .map(|p| p.view.id)
            .collect();
        for id in ids {
            let bot = &self.players[&id];
            let pos = bot.view.p;
            let target = self
                .players
                .values()
                .filter(|p| p.view.id != id && p.view.hp > 0 && !p.view.protected)
                .filter_map(|p| {
                    let delta = p.view.p.sub(pos);
                    let d2 = delta.dot(delta);
                    (d2 < 700. * 700. && self.visible(bot, p)).then(|| (p.view.p, d2.sqrt()))
                })
                .min_by(|a, b| a.1.total_cmp(&b.1));
            let pickup = if bot.pickup == 0 {
                self.pickups
                    .iter()
                    .map(|p| (p.p, p.p.sub(pos).len()))
                    .filter(|p| p.1 < 500.)
                    .min_by(|a, b| a.1.total_cmp(&b.1))
                    .map(|p| p.0)
            } else {
                None
            };
            let mut goal = bot.bot_goal;
            let low = bot.view.hp as f32 / (bot.view.max_hp as f32) < 0.3;
            if let Some((p, d)) = target {
                goal = if low || d < 180. {
                    pos.add(pos.sub(p).unit().mul(300.))
                } else {
                    p
                };
            } else if let Some(p) = pickup {
                goal = p;
            } else if goal.sub(pos).len() < 80. || self.tick % 150 == 0 {
                goal = V::new(80. + self.rand() * 3840., 80. + self.rand() * 3840.);
            }
            let mut dir = goal.sub(pos).unit();
            if self
                .obstacles
                .iter()
                .filter(|o| o.kind != 3)
                .any(|o| segment(pos, pos.add(dir.mul(80.)), o.p, o.r + R + 4.).is_some())
            {
                let left = V::new(-dir.y, dir.x);
                let right = left.mul(-1.);
                dir = if self
                    .obstacles
                    .iter()
                    .filter(|o| o.kind != 3)
                    .all(|o| segment(pos, pos.add(left.mul(60.)), o.p, o.r + R + 2.).is_none())
                {
                    left
                } else {
                    right
                };
            }
            let error = (self.rand() - 0.5) * 0.35;
            let bot = self.players.get_mut(&id).unwrap();
            bot.bot_goal = goal;
            bot.input = dir;
            bot.last_input = self.tick;
            if let Some((p, d)) = target {
                let aim = (p.y - pos.y).atan2(p.x - pos.x) + error;
                bot.view.aim = aim;
                let clear = self
                    .obstacles
                    .iter()
                    .filter(|o| o.kind != 3)
                    .all(|o| segment(pos, p, o.p, o.r + 8.).is_none());
                if clear && d < skill(bot.view.class).range && self.tick >= bot.global {
                    let slot = if bot.pickup > 0 && bot.pickup != 11 {
                        1
                    } else if self.tick >= bot.ready {
                        2
                    } else {
                        0
                    };
                    if slot > 0 {
                        bot.casts.push((slot, aim, d.min(350.)));
                    }
                }
            }
            if bot.pickup == 11 && low {
                bot.casts.push((1, 0., 0.));
            }
        }
    }
    fn visible(&self, viewer: &Player, other: &Player) -> bool {
        let d = viewer.view.p.sub(other.view.p);
        if other.reveal_until > self.tick || d.dot(d) <= 100. * 100. {
            return true;
        }
        let inside = |p: V, o: &Obstacle| {
            let d = p.sub(o.p);
            d.dot(d) < o.r * o.r
        };
        let bush = self
            .obstacles
            .iter()
            .find(|o| o.kind == 3 && inside(other.view.p, o));
        bush.is_none_or(|o| inside(viewer.view.p, o))
    }
    // Do not expose support casts, pickups or locations in a concealment bush.
    // Damage reveals a victim by existing rules; redact concealed/missing source IDs.
    fn event_for(e: &CombatEvent, viewer: &Player, visible_ids: &[u32]) -> Option<CombatEvent> {
        let vid = viewer.view.id;
        if e.kind == EventKind::Reject {
            return (e.target == vid).then(|| e.clone());
        }
        let actor_visible = |id| id == vid || visible_ids.contains(&id);
        if e.target != 0 && !actor_visible(e.target) {
            return None;
        }
        if let Some((center, r)) = e.concealment {
            let d = viewer.view.p.sub(center);
            let at = viewer.view.p.sub(e.p);
            if d.dot(d) >= r * r
                && at.dot(at) > 100. * 100.
                && e.target != vid
                && !e.revealed_at_emit
            {
                return None;
            }
        }
        let mut wire = e.clone();
        if wire.source != 0 && !actor_visible(wire.source) {
            wire.source = 0;
        }
        Some(wire)
    }
    pub fn publish(&mut self) {
        let mut scores: Vec<_> = self
            .players
            .values()
            .map(|p| Score {
                id: p.view.id,
                name: p.view.name.clone(),
                class: p.view.class,
                kills: p.view.kills,
                deaths: p.view.deaths,
                assists: p.view.assists,
                reached_tick: p.reached_tick,
                bot: p.view.bot,
            })
            .collect();
        scores.sort_by_key(|p| (std::cmp::Reverse(p.kills), p.deaths, p.reached_tick, p.id));
        let online = self
            .players
            .values()
            .filter(|p| p.disconnected.is_none() && !p.view.bot)
            .count();
        for p in self
            .players
            .values()
            .filter(|p| p.disconnected.is_none() && !p.view.bot)
        {
            let center = p.view.p;
            let x = (center.x - 800.).clamp(0., SIZE - 1600.);
            let y = (center.y - 450.).clamp(0., SIZE - 900.);
            let near =
                |v: V| v.x >= x - 250. && v.x <= x + 1850. && v.y >= y - 250. && v.y <= y + 1150.;
            let visible: Vec<_> = self
                .players
                .values()
                .filter(|a| a.view.id != p.view.id && near(a.view.p) && self.visible(p, a))
                .collect();
            let visible_ids: Vec<_> = visible.iter().map(|a| a.view.id).collect();
            let snap = Snapshot {
                room: self.room,
                tick: self.tick,
                me: Some(p.view.clone()),
                ack: p.seq,
                pickup: p.pickup,
                cooldown: p.ready.saturating_sub(self.tick),
                respawn: if p.view.hp == 0 {
                    p.respawn.saturating_sub(self.tick)
                } else {
                    0
                },
                players: visible
                    .iter()
                    .filter(|a| a.view.hp > 0)
                    .map(|a| a.view.clone())
                    .collect(),
                shots: self.shots.iter().filter(|a| near(a.p)).cloned().collect(),
                pickups: self.pickups.iter().filter(|a| near(a.p)).cloned().collect(),
                obstacles: Some(
                    self.obstacles
                        .iter()
                        .filter(|a| near(a.p))
                        .cloned()
                        .collect(),
                ),
                scores: Some(scores.clone()),
                hits: self.hits.iter().filter(|a| near(a.p)).cloned().collect(),
                events: self
                    .events
                    .iter()
                    .filter(|e| near(e.p))
                    .filter_map(|e| Self::event_for(e, p, &visible_ids))
                    .collect(),
                online,
                owner: if self.invite.is_some() {
                    self.players
                        .values()
                        .filter(|p| !p.view.bot)
                        .map(|p| p.view.id)
                        .min()
                } else {
                    None
                },
            };
            p.tx.send_replace(Arc::new(snap));
        }
        self.hits.clear();
    }
}
pub struct Arena {
    rooms: BTreeMap<u32, World>,
    next_room: u32,
    empty_since: BTreeMap<u32, u64>,
    tick: u64,
    pending: std::collections::VecDeque<Finished>,
    saving: Option<(usize, oneshot::Receiver<Result<(), String>>)>,
    checkpointing: Option<oneshot::Receiver<Result<(), String>>>,
    next_checkpoint: u64,
    retry_at: u64,
    db_failed: bool,
    disconnects: u64,
    save_errors: u64,
    bot_target: usize,
    max_rooms: usize,
}
impl Arena {
    pub fn new() -> Self {
        Self {
            rooms: BTreeMap::new(),
            next_room: 1,
            empty_since: BTreeMap::new(),
            tick: 0,
            pending: Default::default(),
            saving: None,
            checkpointing: None,
            next_checkpoint: 900,
            retry_at: 0,
            db_failed: false,
            disconnects: 0,
            save_errors: 0,
            bot_target: std::env::var("ARENA_BOTS")
                .ok()
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(10)
                .min(10),
            max_rooms: std::env::var("ARENA_MAX_ROOMS")
                .ok()
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(10)
                .clamp(1, 100),
        }
    }
    pub fn command(&mut self, c: Command) {
        match c {
            Command::Join(j, identity, conn, key, tx, reply) => {
                if self.pending.len() > 300 || self.db_failed || !j.valid() {
                    let _ = reply.send(Err("SERVER_BUSY"));
                    return;
                }
                let existing = self
                    .rooms
                    .iter()
                    .find(|(_, w)| w.players.values().any(|p| p.user_id == identity.user_id))
                    .map(|(id, _)| *id);
                let mode = j.mode.as_str();
                if mode == "resume" && existing.is_none() {
                    let _ = reply.send(Err("SESSION_EXPIRED"));
                    return;
                }
                let requested = match mode {
                    "" | "public" | "resume" => None,
                    "private_join" => {
                        let code = j.code.trim().to_ascii_uppercase();
                        if code.len() != 6 || !code.bytes().all(|b| b.is_ascii_alphanumeric()) {
                            let _ = reply.send(Err("ROOM_CODE_INVALID"));
                            return;
                        }
                        match self
                            .rooms
                            .iter()
                            .find(|(_, w)| w.invite.as_deref() == Some(code.as_str()))
                            .map(|(id, _)| *id)
                        {
                            Some(id) => Some(id),
                            None => {
                                let _ = reply.send(Err("ROOM_NOT_FOUND"));
                                return;
                            }
                        }
                    }
                    "private_create" => {
                        if !(2..=30).contains(&j.capacity.unwrap_or(10)) {
                            let _ = reply.send(Err("ROOM_CAPACITY_INVALID"));
                            return;
                        }
                        None
                    }
                    _ => {
                        let _ = reply.send(Err("ROOM_MODE_INVALID"));
                        return;
                    }
                };
                if let Some(id) = existing {
                    if mode == "private_create" || requested.is_some_and(|r| r != id) {
                        let _ = reply.send(Err("SESSION_ACTIVE"));
                        return;
                    }
                }
                let available = if mode == "private_create" {
                    None
                } else if requested.is_some() {
                    requested
                } else {
                    self.rooms
                        .iter()
                        .filter(|(_, w)| w.invite.is_none() && w.players.len() < w.capacity)
                        .max_by_key(|(_, w)| w.players.len())
                        .map(|(id, _)| *id)
                };
                let room = if let Some(id) = existing.or(available) {
                    id
                } else {
                    if mode == "resume" {
                        let _ = reply.send(Err("SESSION_EXPIRED"));
                        return;
                    }
                    if self.rooms.len() >= self.max_rooms {
                        let _ = reply.send(Err("ROOM_LIMIT"));
                        return;
                    }
                    let id = self.next_room;
                    self.next_room += 1;
                    let mut w = World::new();
                    w.room = id;
                    if mode == "private_create" {
                        let code = loop {
                            let Ok(secret) = crate::db::token() else {
                                let _ = reply.send(Err("SERVER_BUSY"));
                                return;
                            };
                            let alphabet = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
                            let code = (0..6)
                                .map(|i| {
                                    let n = u8::from_str_radix(&secret[i * 2..i * 2 + 2], 16)
                                        .expect("hex token");
                                    alphabet[(n & 31) as usize] as char
                                })
                                .collect::<String>();
                            if !self
                                .rooms
                                .values()
                                .any(|r| r.invite.as_deref() == Some(code.as_str()))
                            {
                                break code;
                            }
                        };
                        w.invite = Some(code);
                        w.capacity = j.capacity.unwrap_or(10);
                        w.private_bots = j.bots;
                    }
                    self.rooms.insert(id, w);
                    id
                };
                let w = self.rooms.get_mut(&room).unwrap();
                if existing.is_none() && w.players.len() >= w.capacity {
                    if let Some(bot) = w.players.values().find(|p| p.view.bot).map(|p| p.view.id) {
                        w.finish(bot);
                    }
                }
                match w.join(j, identity, conn, key, tx) {
                    Ok(id) => {
                        if reply
                            .send(Ok(Joined {
                                id,
                                room,
                                code: w.invite.clone(),
                                capacity: w.capacity,
                            }))
                            .is_err()
                        {
                            w.disconnect(conn, true);
                        }
                    }
                    Err(()) => {
                        let _ = reply.send(Err("ROOM_FULL"));
                    }
                }
            }
            Command::Input(conn, i) => {
                if let Some(w) = self.rooms.values_mut().find(|w| {
                    w.players
                        .values()
                        .any(|p| p.conn == conn && p.disconnected.is_none())
                }) {
                    w.input(conn, i);
                }
            }
            Command::Leave(conn, explicit) => {
                if let Some(w) = self.rooms.values_mut().find(|w| {
                    w.players
                        .values()
                        .any(|p| p.conn == conn && p.disconnected.is_none())
                }) {
                    if !explicit {
                        self.disconnects += 1;
                    }
                    w.disconnect(conn, explicit);
                }
            }
        }
    }
    pub fn step(&mut self, db: &crate::db::Db) {
        self.tick += 1;
        for (id, w) in &mut self.rooms {
            if self.tick % 30 == 0 {
                w.maintain_bots(if w.invite.is_some() && !w.private_bots {
                    0
                } else {
                    self.bot_target.min(w.capacity)
                });
            }
            if self.tick % 6 == 0 {
                w.bot_step();
            }
            w.step();
            if self.tick % 2 == 0 {
                w.publish();
            }
            self.pending.extend(w.finished.drain(..));
            if w.players.is_empty() {
                self.empty_since.entry(*id).or_insert(self.tick);
            } else {
                self.empty_since.remove(id);
            }
        }
        let tick = self.tick;
        self.rooms
            .retain(|id, _| !self.empty_since.get(id).is_some_and(|t| tick - *t >= 1800));
        self.empty_since.retain(|id, _| self.rooms.contains_key(id));
        self.flush(db);
        if self.tick >= self.next_checkpoint && self.checkpointing.is_none() && !self.db_failed {
            self.send_checkpoint(db);
        }
    }
    pub fn metrics(&self) -> serde_json::Value {
        let mut humans = 0;
        let mut grace = 0;
        let mut bots = 0;
        for p in self.rooms.values().flat_map(|w| w.players.values()) {
            if p.view.bot {
                bots += 1;
            } else if p.disconnected.is_some() {
                grace += 1;
            } else {
                humans += 1;
            }
        }
        serde_json::json!({"rooms":self.rooms.len(),"private_rooms":self.rooms.values().filter(|w|w.invite.is_some()).count(),"humans":humans,"bots":bots,"reconnect_grace":grace,"pending_saves":self.pending.len(),"db_failed":self.db_failed,"save_errors":self.save_errors,"disconnects":self.disconnects})
    }
    pub fn ready(&self) -> bool {
        !self.db_failed && self.pending.len() <= 300
    }
    pub fn finish_all(&mut self) {
        for w in self.rooms.values_mut() {
            let ids = w.players.keys().copied().collect::<Vec<_>>();
            for id in ids {
                w.finish(id);
            }
            self.pending.extend(w.finished.drain(..));
        }
    }
    pub fn saved(&self) -> bool {
        self.pending.is_empty() && self.saving.is_none() && self.checkpointing.is_none()
    }
    fn send_checkpoint(&mut self, db: &crate::db::Db) {
        let sessions = self
            .rooms
            .values()
            .flat_map(|w| {
                w.players
                    .values()
                    .filter(|p| !p.view.bot)
                    .map(|p| w.session(p))
            })
            .collect::<Vec<_>>();
        let (tx, rx) = oneshot::channel();
        if db
            .try_send(crate::db::Request::Checkpoint(sessions, tx))
            .is_ok()
        {
            self.checkpointing = Some(rx);
            self.next_checkpoint = self.tick + 900;
        }
    }
    pub fn flush(&mut self, db: &crate::db::Db) {
        if let Some(rx) = self.checkpointing.as_mut() {
            match rx.try_recv() {
                Ok(Ok(())) => {
                    self.checkpointing = None;
                    if self.pending.is_empty() {
                        self.db_failed = false;
                    }
                }
                Ok(Err(_)) | Err(oneshot::error::TryRecvError::Closed) => {
                    self.checkpointing = None;
                    self.db_failed = true;
                    self.save_errors += 1;
                    self.retry_at = self.tick + 30;
                }
                Err(oneshot::error::TryRecvError::Empty) => {}
            }
        }
        if let Some((n, rx)) = self.saving.as_mut() {
            match rx.try_recv() {
                Ok(Ok(())) => {
                    self.pending.drain(..*n);
                    self.saving = None;
                    self.db_failed = false;
                }
                Ok(Err(_)) | Err(oneshot::error::TryRecvError::Closed) => {
                    self.saving = None;
                    self.db_failed = true;
                    self.save_errors += 1;
                    self.retry_at = self.tick + 30;
                }
                Err(oneshot::error::TryRecvError::Empty) => return,
            }
        }
        if self.tick < self.retry_at {
            return;
        }
        if !self.pending.is_empty() {
            let batch = self.pending.iter().take(64).cloned().collect::<Vec<_>>();
            let n = batch.len();
            let (tx, rx) = oneshot::channel();
            match db.try_send(crate::db::Request::Save(batch, tx)) {
                Ok(()) => self.saving = Some((n, rx)),
                Err(tokio::sync::mpsc::error::TrySendError::Closed(_)) => self.db_failed = true,
                Err(_) => {}
            }
        } else if self.db_failed && self.checkpointing.is_none() {
            self.send_checkpoint(db);
        }
    }
    pub fn drain_tick(&mut self, db: &crate::db::Db) {
        self.tick += 1;
        self.flush(db);
    }
}
fn move_circle(mut p: V, d: V, obs: &[Obstacle]) -> V {
    p.x = (p.x + d.x).clamp(R, SIZE - R);
    p.y = (p.y + d.y).clamp(R, SIZE - R);
    for _ in 0..3 {
        for o in obs {
            if o.kind == 3 {
                continue;
            }
            let v = p.sub(o.p);
            let min = R + o.r;
            let squared = v.dot(v);
            if squared < min * min {
                let l = squared.sqrt();
                let n = if l > 0.001 {
                    v.mul(1. / l)
                } else {
                    V::new(1., 0.)
                };
                p = o.p.add(n.mul(min));
            }
        }
        p.x = p.x.clamp(R, SIZE - R);
        p.y = p.y.clamp(R, SIZE - R);
    }
    p
}
fn segment(a: V, b: V, c: V, r: f32) -> Option<f32> {
    let d = b.sub(a);
    let f = a.sub(c);
    let cc = f.dot(f) - r * r;
    if cc <= 0. {
        return Some(0.);
    }
    let aa = d.dot(d);
    if aa < 0.00001 {
        return None;
    }
    let bb = f.dot(d);
    let disc = bb * bb - aa * cc;
    if disc < 0. {
        return None;
    }
    let t = (-bb - disc.sqrt()) / aa;
    if (0. ..=1.).contains(&t) {
        Some(t)
    } else {
        None
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn swept_hit() {
        assert!(segment(V::new(0., 0.), V::new(100., 0.), V::new(50., 0.), 5.).is_some());
        assert!(segment(V::new(0., 0.), V::new(100., 0.), V::new(50., 20.), 5.).is_none());
    }
    #[test]
    fn fountains_are_solid_and_leave_walkable_space() {
        let w = World::new();
        let fountains: Vec<_> = w.obstacles.iter().filter(|o| o.kind == 4).collect();
        assert_eq!(fountains.len(), 4);
        for f in fountains {
            assert_eq!(f.r, 72.);
            assert!(
                w.obstacles
                    .iter()
                    .filter(|o| o.id != f.id)
                    .all(|o| o.p.sub(f.p).len() >= f.r + o.r + 100.)
            );
            assert!(!w.clear(f.p, R));
            let start = f.p.add(V::new(f.r + R + 5., 0.));
            let end = move_circle(start, V::new(-15., 0.), &w.obstacles);
            assert!(end.sub(f.p).len() >= f.r + R - 0.01);
            assert!(segment(start, f.p, f.p, f.r + 8.).is_some());
        }
        assert!(w.pickups.iter().all(|p| w.clear(p.p, 18.)));
    }
    #[test]
    fn fountain_blocks_projectile_in_world_step() {
        let mut w = World::new();
        w.obstacles.clear();
        w.pickups.clear();
        let p = V::new(500., 500.);
        w.obstacles.push(Obstacle {
            id: 999999,
            p,
            r: 72.,
            kind: 4,
        });
        let a = add(&mut w, 1, 1, V::new(350., 500.));
        let b = add(&mut w, 2, 2, V::new(650., 500.));
        w.players.get_mut(&a).unwrap().casts.push((2, 0., 0.));
        for _ in 0..12 {
            w.step();
        }
        assert_eq!(w.players[&b].view.hp, 100);
        assert!(w.shots.is_empty());
    }
    #[test]
    fn movement_bounds() {
        let p = move_circle(V::new(23., 23.), V::new(-200., -200.), &[]);
        assert_eq!(p.x, R);
        assert_eq!(p.y, R);
    }
    #[test]
    fn map_valid() {
        let w = World::new();
        assert_eq!(w.pickups.len(), 40);
        assert!(w.pickups.iter().all(|p| w.clear(p.p, 18.)));
    }
    fn add(w: &mut World, user_id: i64, conn: u64, position: V) -> u32 {
        let (tx, _) = watch::channel(Arc::new(Snapshot::default()));
        let id = w
            .join(
                Join {
                    kind: "join".into(),
                    version: 1,
                    name: format!("Player {user_id}"),
                    class: 1,
                    color: 0,
                    guest_token: None,
                    compact: false,
                    mode: String::new(),
                    code: String::new(),
                    capacity: None,
                    bots: false,
                },
                Identity {
                    user_id,
                    token: String::new(),
                },
                conn,
                format!("test-{user_id}"),
                tx,
            )
            .unwrap();
        let p = w.players.get_mut(&id).unwrap();
        p.view.p = position;
        p.protect = 0;
        p.view.protected = false;
        id
    }
    #[test]
    fn shield_poison_and_assist() {
        let mut w = World::new();
        w.obstacles.clear();
        w.pickups.clear();
        let a = add(&mut w, 1, 1, V::new(100., 100.));
        let b = add(&mut w, 2, 2, V::new(200., 100.));
        let c = add(&mut w, 3, 3, V::new(300., 100.));
        {
            let p = w.players.get_mut(&b).unwrap();
            p.pickup = 14;
            p.casts.push((1, 0., 0.));
        }
        w.step();
        assert_eq!(w.players[&b].view.shield, 35);
        w.damage(a, b, 4, V::new(200., 100.), V::default());
        assert_eq!(w.players[&b].view.hp, 100);
        assert_eq!(w.players[&b].view.shield, 1);
        w.damage(a, b, 12, V::new(200., 100.), V::default());
        for _ in 0..120 {
            w.step();
        }
        assert_eq!(w.players[&b].view.hp, 77);
        assert!(w.players[&b].poison.is_none());
        w.damage_amount(c, b, 4, V::new(200., 100.), V::default(), 100, true);
        assert_eq!(w.players[&a].view.assists, 1);
        assert_eq!(w.players[&c].view.kills, 1);
        assert_eq!(w.players[&b].view.deaths, 1);
        w.damage_amount(c, b, 4, V::new(200., 100.), V::default(), 100, true);
        assert_eq!(w.players[&c].view.kills, 1);
    }
    #[test]
    fn pickup_race_and_cast_replay() {
        let mut w = World::new();
        w.obstacles.clear();
        w.pickups.clear();
        let a = add(&mut w, 1, 1, V::new(100., 100.));
        let b = add(&mut w, 2, 2, V::new(110., 100.));
        w.pickups.push(Pickup {
            id: 999999,
            p: V::new(100., 100.),
            skill: 5,
            expires: 100,
        });
        w.step();
        assert_eq!(w.players[&a].pickup, 5);
        assert_eq!(w.players[&b].pickup, 0);
        w.players.get_mut(&b).unwrap().view.p = V::new(400., 100.);
        for seq in 1..3 {
            w.input(
                1,
                ClientInput {
                    seq,
                    x: 0.,
                    y: 0.,
                    aim: 1.5,
                    distance: 100.,
                    cast: 1,
                    cast_id: 1,
                },
            );
        }
        w.step();
        assert_eq!(w.shots.len(), 1);
        assert_eq!(w.players[&a].pickup, 0);
    }
    #[test]
    fn bots_are_real_entities_and_not_human_sessions() {
        let mut w = World::new();
        add(&mut w, 1, 1, V::new(100., 100.));
        w.maintain_bots(10);
        assert_eq!(w.players.len(), 10);
        assert_eq!(w.players.values().filter(|p| p.view.bot).count(), 9);
        for _ in 0..60 {
            if w.tick % 6 == 0 {
                w.bot_step();
            }
            w.step();
        }
        assert_eq!(w.players.len(), 10);
        w.finish(w.players.values().find(|p| p.view.bot).unwrap().view.id);
        assert!(w.finished.is_empty());
    }
    #[test]
    fn room_capacity_and_reconnect_generation() {
        let mut arena = Arena::new();
        arena.max_rooms = 2;
        let mut rooms = vec![];
        for n in 1..=31u64 {
            let (tx, _) = watch::channel(Arc::new(Snapshot::default()));
            let (reply, mut rx) = oneshot::channel();
            arena.command(Command::Join(
                Join {
                    kind: "join".into(),
                    version: 1,
                    name: format!("Player {n}"),
                    class: 1,
                    color: 0,
                    guest_token: None,
                    compact: false,
                    mode: String::new(),
                    code: String::new(),
                    capacity: None,
                    bots: false,
                },
                Identity {
                    user_id: n as i64,
                    token: String::new(),
                },
                n,
                format!("key-{n}"),
                tx,
                reply,
            ));
            rooms.push(rx.try_recv().unwrap().unwrap());
        }
        assert_eq!(rooms[0].room, rooms[29].room);
        assert_ne!(rooms[29].room, rooms[30].room);
        let (tx, _) = watch::channel(Arc::new(Snapshot::default()));
        let (reply, mut rx) = oneshot::channel();
        arena.command(Command::Join(
            Join {
                kind: "join".into(),
                version: 1,
                name: "Player 1".into(),
                class: 1,
                color: 0,
                guest_token: None,
                compact: false,
                mode: String::new(),
                code: String::new(),
                capacity: None,
                bots: false,
            },
            Identity {
                user_id: 1,
                token: String::new(),
            },
            99,
            "new".into(),
            tx,
            reply,
        ));
        assert_eq!(rx.try_recv().unwrap().unwrap().id, rooms[0].id);
        arena.command(Command::Leave(1, true));
        assert_eq!(arena.rooms[&rooms[0].room].players.len(), 30);
    }
    #[test]
    fn all_sixteen_skills_emit_authoritative_cast_and_correct_state() {
        for sid in 1..=16 {
            let mut w = World::new();
            w.obstacles.clear();
            w.pickups.clear();
            let a = add(&mut w, 1, 1, V::new(500., 500.));
            {
                let p = w.players.get_mut(&a).unwrap();
                if sid <= 4 {
                    p.view.class = sid;
                    p.view.max_hp = class(sid).0;
                    p.view.hp = p.view.max_hp;
                } else {
                    p.pickup = sid;
                }
                if sid == 11 {
                    p.view.hp = 60;
                }
                p.casts.push((if sid <= 4 { 2 } else { 1 }, 0., 150.));
            }
            w.step();
            assert!(
                w.events
                    .iter()
                    .any(|e| e.kind == EventKind::Cast && e.source == a && e.skill == sid),
                "skill {sid}"
            );
            let p = &w.players[&a];
            if sid <= 4 {
                assert_eq!(p.ready, w.tick + skill(sid).cd);
            } else {
                assert_eq!(p.pickup, 0);
            }
            match sid {
                11 => {
                    assert_eq!(p.view.hp, 90);
                    assert!(
                        w.events
                            .iter()
                            .any(|e| e.kind == EventKind::Heal && e.amount == 30)
                    );
                }
                14 => {
                    assert_eq!(p.view.shield, 35);
                    assert!(
                        w.events
                            .iter()
                            .any(|e| e.kind == EventKind::Shield && e.amount == 35)
                    );
                }
                15 => {
                    assert_eq!(p.boost_until, w.tick + 120);
                    assert!(w.events.iter().any(|e| e.kind == EventKind::Boost));
                }
                13 => {
                    assert_eq!(w.shots[0].explode_at, w.tick + 36);
                    let end = w.tick + 36;
                    while w.tick < end {
                        w.step();
                    }
                    assert!(
                        w.events
                            .iter()
                            .any(|e| e.kind == EventKind::Impact && e.skill == 13)
                    );
                }
                _ => assert!(w.shots.iter().any(|s| s.skill == sid)),
            }
        }
    }
    #[test]
    fn combat_events_private_reject_shield_damage_and_bounded_replay() {
        let mut w = World::new();
        w.obstacles.clear();
        w.pickups.clear();
        let a = add(&mut w, 1, 1, V::new(500., 500.));
        let b = add(&mut w, 2, 2, V::new(850., 500.));
        w.players.get_mut(&b).unwrap().casts.push((1, 0., 0.));
        w.step();
        let reject = w
            .events
            .iter()
            .find(|e| e.kind == EventKind::Reject)
            .unwrap()
            .clone();
        assert_eq!(reject.reason, Some("empty"));
        assert!(World::event_for(&reject, &w.players[&a], &[b]).is_none());
        assert!(World::event_for(&reject, &w.players[&b], &[a]).is_some());
        w.players.get_mut(&b).unwrap().view.shield = 35;
        w.damage(a, b, 1, V::new(850., 500.), V::default());
        let hit = w
            .events
            .iter()
            .find(|e| e.kind == EventKind::Damage)
            .unwrap()
            .clone();
        assert_eq!(
            (hit.source, hit.target, hit.amount, hit.absorbed),
            (a, b, 0, 18)
        );
        w.publish();
        w.publish();
        assert!(w.events.iter().any(|e| e.id == hit.id));
        for _ in 0..13 {
            w.step();
        }
        assert!(!w.events.iter().any(|e| e.id == hit.id));
        for _ in 0..300 {
            w.emit(CombatEvent::new(
                EventKind::Impact,
                a,
                0,
                1,
                V::new(500., 500.),
            ));
        }
        assert_eq!(w.events.len(), 256);
    }
    #[test]
    fn hidden_support_cast_does_not_leak_location_or_attacker_id() {
        let mut w = World::new();
        w.obstacles.clear();
        w.pickups.clear();
        let a = add(&mut w, 1, 1, V::new(100., 100.));
        let b = add(&mut w, 2, 2, V::new(400., 100.));
        w.obstacles.push(Obstacle {
            id: 999999,
            p: V::new(400., 100.),
            r: 48.,
            kind: 3,
        });
        w.emit(CombatEvent::new(
            EventKind::Heal,
            b,
            b,
            11,
            V::new(400., 100.),
        ));
        let e = w.events.back().unwrap().clone();
        assert!(World::event_for(&e, &w.players[&a], &[]).is_none());
        assert!(World::event_for(&e, &w.players[&b], &[a]).is_some());
        // A skipped snapshot must not expose the former hidden heal location
        // when the actor has since walked out or become revealed.
        assert!(World::event_for(&e, &w.players[&a], &[b]).is_none());
        let d = CombatEvent::new(EventKind::Damage, b, a, 12, V::new(100., 100.));
        assert_eq!(World::event_for(&d, &w.players[&a], &[]).unwrap().source, 0);
    }
    #[test]
    fn hidden_player_not_visible_until_revealed() {
        let mut w = World::new();
        w.obstacles.clear();
        let a = add(&mut w, 1, 1, V::new(100., 100.));
        let b = add(&mut w, 2, 2, V::new(400., 100.));
        w.obstacles.push(Obstacle {
            id: 999999,
            p: V::new(400., 100.),
            r: 48.,
            kind: 3,
        });
        assert!(!w.visible(&w.players[&a], &w.players[&b]));
        w.players.get_mut(&b).unwrap().reveal_until = w.tick + 60;
        assert!(w.visible(&w.players[&a], &w.players[&b]));
    }
}
