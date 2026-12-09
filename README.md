# Đại Chiến Cổ Đại — Ancient Arena

Web arena FFA thời gian thực. Một binary Rust phục vụ HTML/CSS/JS, HTTP và WebSocket.
World state chỉ nằm trong RAM; SQLite lưu danh tính khách, kết quả phiên chơi và checkpoint thống kê. Không cần Node.js, Redis hoặc PostgreSQL.

## Chạy dev trên Arch Linux

```sh
cd /root/projects/ancient-arena
cargo run
```

Mở http://127.0.0.1:8088 trên máy chạy server. Mở trình duyệt thường và một cửa sổ
ẩn danh (hoặc hai browser profile) để chơi bằng hai danh tính khác nhau.
Hai tab dùng chung localStorage sẽ dùng cùng guest token: kết nối mới thay thế kết nối cũ.

Mặc định server chỉ bind loopback. Muốn thử trên hai thiết bị qua mạng riêng,
chủ động chọn địa chỉ IP riêng bằng ARENA_BIND; không public server dev lên Internet.
Production cần TLS, reverse proxy, hardening và benchmark riêng.

## Cấu hình hiện tại

| Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|
| ARENA_BIND | 127.0.0.1:8088 | Listen address |
| ARENA_DB | data/game.db | Đường dẫn SQLite |
| ARENA_BOTS | 10 | Mục tiêu tổng người + bot khi ít người (0 để tắt bot) |
| ARENA_MAX_ROOMS | 10 | Giới hạn room trên process (1–100) |

Gameplay: tối đa 30 entity/room, map 4000 x 4000, simulation 30 Hz, snapshot 15 Hz.
Chỉ số class/skill được tập trung trong hàm class/skill ở src/game.rs.
Chưa có config.toml hay API hot reload; không đổi riêng số liệu frontend khi sửa tốc độ.

## Điều khiển

- WASD/mũi tên: di chuyển; chuột: ngắm.
- Chuột trái: pickup (tiêu hao một lần), chuột phải/Space: skill nguồn gốc.
- Có 4 class, 12 pickup, PvP, bot phía server, minimap, leaderboard, hồi sinh.
- Bot có nhãn [Bot], không được tính vào số người thật.
- Đóng kết nối: nhân vật được giữ 15 giây. Rời trận: kết thúc ngay và ghi thống kê.
- Khi chết, tự hồi sinh sau 5 giây với 3 giây bất tử; tấn công hủy bất tử.

## Kiểm thử

```sh
cargo test --offline
cargo build --offline
python3 tests/smoke.py
```

Smoke test tạo server trên cổng ngẫu nhiên localhost, tắt bot, dùng SQLite tạm
và hai kết nối WebSocket thực. Kiểm tra HTTP, movement, PvP, respawn, reconnect,
invalid token, persistence qua restart. Không ghi vào database mặc định.
Kết thúc test sẽ tắt server và xóa database tạm.

## Phạm vi bản dev và giới hạn

- JSON snapshot trong vùng quan tâm, watch channel giữ snapshot mới nhất. Client compact nhận lại địa hình và leaderboard khi thay đổi.
- Collision vòng tròn và swept projectile; hiện quét các entity trong room,
  chưa tối ưu spatial hash. Room mô phỏng tuần tự trong một task.
- SQLite WAL, một writer riêng, prepared statements, transaction, token SHA-256.
  V1 ứng viên giữ pending tới commit ACK, retry khi lỗi và checkpoint thống kê mỗi 30 giây. Crash vẫn có thể mất phần sau checkpoint cuối; khi ổ đĩa lỗi không bảo đảm phục hồi.
- Guest token lưu trong localStorage, chỉ dùng môi trường dev/private; chưa có
  đăng ký tài khoản, HttpOnly cookie hoặc hardening production.
- V1 ứng viên có private room, profile và mobile joystick. Chưa có moderation từ điển, ranked, shop, UI lobby số người online toàn hệ thống hoặc RTT ping riêng (HUD hiển thị ACK/jitter).
- Playwright Chromium headless đã chạy trên Arch (tận dụng Node/Playwright có sẵn). Chưa đo FPS trên máy người chơi thực.

## Batch 4.1 – Visual Foundation

- 4 class × 7 màu: 28 sprite thân/mũ và 5 sprite địa hình cache tại Canvas phụ; mắt, tay và trạng thái vẫn realtime.
- Ground pattern cache, cỏ/hoa trang trí xác định từ tile; không gửi dữ liệu trang trí qua mạng.
- Phân lớp bóng đổ, vật thể mặt đất, cây/nhân vật theo Y, projectile/nhãn và HUD.
- Bốn fountain kind=4 bán kính 72 do server sinh, có collision như đá; không hồi máu hoặc buff. Bụi kind=3 vẫn dùng visibility hiện có; không đổi hitbox nhân vật 22.
- Không đổi chỉ số class, skill hoặc SQLite schema.

### Kiểm thử hình ảnh và hiệu năng

Chạy cùng release binary trong server loopback và database tạm. Node/Playwright chỉ phục vụ kiểm thử, không phải runtime game. Dùng Node có sẵn; đặt PLAYWRIGHT_MODULE tới module Playwright nếu không nằm trong node_modules của project.

```sh
cargo test --locked --offline
cargo build --release --locked --offline
export ARENA_BINARY="$PWD/target/release/ancient-arena"
python3 tests/smoke.py
ARENA_COMPACT=1 python3 tests/smoke.py
node tests/ui.cjs
node tests/perf.cjs
```

Screenshot thật: `target/artifacts/batch-4.1/{lobby,characters,arena,arena-client-b}.png`.
UI test dùng 2 browser không bot để xác định chính xác visibility; benchmark browser dùng bot, tải 30 client trong 1 phòng. Chromium headless trên Arch thiếu một số glyph emoji/font; cần kiểm tra thiết bị người chơi trước khi chốt UI.

Kết quả Batch 4.1 release: 11 unit test PASS; smoke protocol cũ và compact PASS; Playwright 28/28 variant, 2 browser, 0 page/HTTP errors; headless 60 FPS, frame p95 16.8 ms, draw p95 0.7 ms; 30 client tick 29.99 Hz, tick p95 0.679 ms, snapshot p50 2458 B. Đây là benchmark ngắn 5 giây, không phải stress test dài hạn.

Kết quả lịch sử của Batch 4.1; xem Batch 4.2–4.6 bên dưới để biết bản hiện hành.

## Batch 4.2–4.6 – Full Game Polish

- 16 icon/projectile sprite Canvas tự vẽ, trail, vòng tác động và cảnh báo bom theo fuse tick; VFX/âm thanh không quyết định damage.
- Event authoritative: cast, reject, impact, damage (HP/khiên), heal, shield, boost, pickup, death, respawn. ID theo room và tick; lưu tối đa 256 event / 12 tick, lọc theo vùng nhìn và ẩn nấp, socket chỉ gửi event tick mới hơn snapshot đã gửi. Event hiển thị best-effort; state HP/inventory/cooldown vẫn authoritative. Legacy hits giữ tương thích.
- Idle/movement/cast/hit/death/respawn animation, blink, trạng thái stun/slow/shield/poison/boost, camera shake tùy chọn; không hit-stop simulation.
- Lobby preview, icon class/skill không phụ thuộc emoji, HUD cooldown, thông báo từ chối, kill feed theo visibility, minimap viewport, graphics preset và Web Audio có giới hạn 16 oscillator. Cài đặt lưu localStorage, âm thanh chỉ bật sau tương tác.
- Preset Nhẹ/Cân bằng/Đẹp: 0.9/1.6/2.0736 triệu pixel; particle cap 80/180/300; các tín hiệu gameplay giữ ở tất cả preset.
- Tối ưu vòng lặp collision bằng squared distance, lọc mục tiêu bot theo khoảng cách trước visibility, cache vùng bụi của event và dùng lại visibility trong snapshot. Không đổi tick, gameplay stats hoặc schema SQLite; chưa cần spatial hash/multi-worker.

### Kiểm thử bản release

Dùng các lệnh ở Batch 4.1. Thêm các bài tải:

```sh
ARENA_LOAD_ONLY=1 ARENA_LOAD=100 node tests/perf.cjs
ARENA_LOAD_ONLY=1 ARENA_LOAD=300 node tests/perf.cjs
ARENA_LOAD_ONLY=1 ARENA_LOAD=300 ARENA_DURATION_MS=30000 node tests/perf.cjs
```

Ảnh Playwright: `target/artifacts/batch-4.6/{lobby,characters,skills,arena,arena-client-b,combat,settings}.png`.

Kết quả release: 14 unit test PASS (bao gồm 16 skill cast/event, event private/bounded/visibility), cả 2 smoke regression PASS, Playwright 28/28 nhân vật và 16/16 sprite, 2 browser thực, settings và cooldown reject PASS, không lỗi JS/HTTP. Browser 60 FPS, frame p95 16.8 ms, draw p95 1.0 ms (một browser với bot). Tải 5 giây: 30 client/1 room tick p95 0.854 ms, snapshot p50 2566 B; 100 client/4 room tick p95 1.442 ms, snapshot p50 2781 B; 300 client/10 room tick p95 5.242 ms, snapshot p50 2841 B. Tải 300 client 30 giây: 135000 snapshot, không disconnect, median tick 30.01 Hz, min 30 Hz, ACK p95 42.34 ms, snapshot p50 2802 B, 300/300 phiên SQLite, integrity ok. Các batch profiling 150 tick có p95 3.949–5.885 ms, max 11.478 ms. Đo loopback trên Arch, không phải 300 người thật hay stress test dài hạn. Không chỉnh cân bằng khi chưa có playtest người dùng.

Chưa có test hình ảnh mọi tổ hợp va chạm của 16 skill trên nhiều thiết bị, chưa nghe kiểm duyệt âm thanh trực tiếp bằng tai người và chưa đo FPS máy người chơi. Chưa có phòng riêng/mobile/profile UI, production TLS/hardening hoặc crash recovery.


## Batch 5 — V1 release candidate (chưa triển khai)

Ứng viên build riêng, không ghi đè binary Batch 4.6 đang phục vụ Tailscale:

\`\`\`sh
CARGO_BUILD_JOBS=2 cargo build --release --locked --offline --target-dir target/v1
export ARENA_BINARY="$PWD/target/v1/release/ancient-arena"
python3 tests/release.py
python3 tests/smoke.py
ARENA_COMPACT=1 python3 tests/smoke.py
node tests/ui.cjs
node tests/ui-v1.cjs
ARENA_LOAD_ONLY=1 ARENA_LOAD=300 ARENA_DURATION_MS=30000 node tests/perf.cjs
\`\`\`

- Private: mã ngẫu nhiên 6 ký tự, sức chứa 2–30 (mặc định 10), tùy chọn bot khi tạo. Chủ phòng chuyển theo người vào sớm nhất còn trong phòng; room state RAM, hủy sau 60 giây trống. Public không ghép vào private; resume đúng phiên trong grace.
- API /api/me và /api/me/sessions: Bearer guest token; phân trang 20 mặc định, tối đa 50; chỉ đọc dữ liệu người xác thực. K/D không chia 0. Guest token không ở URL.
- Mobile: Pointer Events/capture, joystick và vùng ngắm độc lập, hai nút skill, reset khi mất focus/cancel, preset Nhẹ mặc định cho touch. Desktop giữ nguyên.
- SQLite WAL synchronous FULL; migration transactional user_version=1; thêm session_checkpoints (payload tuyệt đối), private_room, class_id, balance_json. Phiên hoàn tất idempotent; ACK sau commit, retry theo batch tối đa 64 kết quả, ngừng nhận join khi lỗi kéo dài/backlog cao. Checkpoint mỗi 30 giây, khôi phục thống kê đã commit khi khởi động; không phục hồi world. SIGTERM/SIGINT ngừng tiếp nhận và chờ kết toán tối đa 30 giây; lỗi không báo thành công.
- Health /health/ready trả 503 khi DB lỗi/backlog cao hoặc draining; /health/live riêng. Tối đa 512 socket nâng cấp đồng thời, giới hạn thử mã mời/tạo private 30/phút/IP, tạo guest 360/phút/IP; cùng-origin check và input limits giữ nguyên. Đây chưa phải bảo vệ Internet production.
- ARENA_PROFILE=1 log tick và số phòng, human/bot, reconnect grace, pending, lỗi lưu, disconnect, command queue. Kiểm tra ổ đĩa bằng df -h data. Không tự cài monitoring.
- Telemetry lưu theo phiên: cast/hit_cast/damage, human/bot, completed life ticks; đọc báo cáo với python3 tests/balance_report.py PATH_DB_V1. Không suy diễn balance từ bot/test client; không đổi class stats.
- Audio resume timeout 2,5 giây; fallback mute khi không mở được. Kiểm thử desktop/audio trên Chromium đã pass sau khi worker có đủ task.

### Nghiệm thu thực tế

14 unit test PASS. Hai smoke protocol PASS; smoke compact cuối có telemetry PASS. Release integration PASS migration legacy, private create/join/capacity/isolation/reconnect/chuyển chủ, API auth/pagination, invite rate limit, DB busy/readiness/retry, SIGTERM với client, crash checkpoint/idempotent replay, online backup/restore DB tạm. Desktop Playwright PASS 28 sprite nhân vật/16 skill và audio; mobile Chromium 844x390 PASS hai touch đồng thời, movement/cast/cancel và profile, 0 lỗi browser. Screenshot: target/artifacts/batch-5/{lobby-private,mobile-arena,mobile-profile,desktop-profile}.png.

V1 release trước khi bổ sung log metrics: desktop 60 FPS/frame p95 16.8ms/draw p95 0.9ms; 30 clients snapshot p50 2576B ACK p95 28.36ms; 100 clients snapshot p50 2778B ACK p95 38.19ms; 300 clients 60s 269986 snapshots, 30.01Hz, ACK p95 41.35ms, 300/300 persisted, 0 disconnect. Bản cuối có metrics: 30 clients tick p95 0.791ms, snapshot p50 2866B, ACK p95 34.57ms; 300 clients 30s 134998 snapshots, 30.01Hz, ACK p95 41.91ms, snapshot p50 2745B, p95 tick cửa sổ cao nhất 4.787ms, 300/300 persisted, 0 disconnect/lỗi save. Các bài tải là loopback, không phải người thật.

### Release gate còn mở

Ổ đĩa Arch 97% (3.4GB trống khi đo), thấp hơn ngưỡng an toàn đề xuất. Chưa dọn dữ liệu hoặc thay đổi hạ tầng; chưa có backup dài hạn ở nơi lưu độc lập và lịch backup; chưa benchmark soak 5–60 phút, chưa thử thiết bị vật lý/nghe audio bằng tai, chưa có dữ liệu balance người thật. Git chưa có commit, remote và identity chưa được cấu hình. Chưa kiểm chứng mọi tương tác skill/collision, private bot-enabled capacity/expiry dưới tải dài. Không triển khai V1 vào DB chính cho tới khi release gate đạt và không có người đang chơi.

Backup SQLite đang chạy phải dùng Online Backup API (sqlite3 .backup hoặc Python sqlite3.Connection.backup), không copy riêng game.db. Chọn đích có dung lượng đủ, khác nơi lưu chính nếu được phép, kiểm tra integrity_check trên bản restore. Không đặt lịch hoặc xóa backup cũ khi chưa được phép.
