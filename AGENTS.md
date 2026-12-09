# Ancient Arena — hướng dẫn phát triển

- Ưu tiên đơn giản: một Cargo project, Axum/Tokio, rusqlite, Canvas 2D, WebSocket JSON.
- Server là nguồn quyết định movement, HP, damage, cooldown, inventory và điểm.
- Client chỉ gửi input/aim/cast; không chấp nhận vị trí, damage hoặc kill tự khai báo.
- Một owner của world state; không gọi SQLite hoặc network I/O trong simulation tick.
- Không ghi trạng thái realtime vào DB. Ghi kết quả phiên theo transaction và session key duy nhất.
- Giữ số người thật và bot tách biệt. Không dùng mock làm multiplayer.
- Không mở cổng public, cài thêm hạ tầng hoặc deploy production nếu chưa được yêu cầu.
- Test thay đổi gameplay bằng cargo test; thay đổi protocol/persistence chạy tests/smoke.py.
- Test UI bằng browser khi có môi trường, không coi socket smoke là visual test.
- Ưu tiên giữ API và rule ổn định, cập nhật README khi thay đổi nghiệp vụ.
