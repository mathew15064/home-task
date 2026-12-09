# Kiến trúc dev hiện tại

Browser Canvas → Axum HTTP/WebSocket → bounded command queue → Arena/World.
World tick 30 Hz, snapshot 15 Hz qua per-connection watch channel. Room chứa
tối đa 30 entity; matchmaking chọn room còn chỗ đông nhất, tạo room mới khi cần.
Kết nối dùng guest credential 256-bit do server sinh, SQLite chỉ lưu SHA-256.
Room khôi phục entity khi reconnect trong 450 tick; kết nối mới thay thế kết nối cũ.

SQLite chạy trong một thread riêng, nhận Auth/Save qua bounded channel; V1 ứng viên thêm ACK, Checkpoint và Profile.
Phiên hoàn tất ghi game_sessions và cộng player_stats trong một transaction
idempotent, theo session key ngẫu nhiên. World state không lưu trong SQLite.

Các bảng: users, auth_sessions, player_profiles, player_stats, game_sessions.
Dữ liệu replay/hiệu ứng không lưu. Khi process khởi động lại tạo world mới.
Không thực hiện crash recovery của world trong V1; chỉ kết toán thống kê checkpoint đã commit.

Tham khảo README để chạy, kiểm thử và xem giới hạn. Bản này chưa phải production.

Client compact bỏ dữ liệu địa hình/leaderboard không đổi. Combat event giữ cửa sổ RAM có giới hạn 12 tick/256 event, không ghi DB; server lọc vùng quan sát và che vị trí ẩn nấp tại lúc tạo event; per-socket bỏ event đã gửi. Frontend dùng sprite Canvas cache, bounded particles, Web Audio có giới hạn, ba preset chỉ đổi hiển thị. State server vẫn là nguồn quyết định.


## V1 candidate / Batch 5

Arena giữ public/private trong RAM; private code chỉ trả về kết nối phòng được xác thực, chủ phòng xác định từ người còn trong phòng vào sớm nhất. Mobile chuyển touch thành cùng input x/y/aim/cast. Profile API đọc theo guest token qua DB writer, không đọc trực tiếp trong tick.

Final results nằm trong pending cho tới commit ACK. Batch retry dùng session key idempotent; checkpoint RAM counters ghi theo chu kỳ và khi khởi động kết toán checkpoint còn lại. Migration phiên bản 1 có transaction; WAL FULL. SIGTERM/SIGINT ngừng join, finalize session, chờ ACK tối đa 30 giây. Readiness báo tình trạng persistence; metrics tùy chọn. Không có distributed queue. Release candidate chưa deploy, xem gate README.
