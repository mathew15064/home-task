# Session Log — 20260916-2400-glass-s4b-charts-xterm

**Ngày:** 2026-09-16
**Loại:** Refactor (UI — Chart.js + Xterm)
**Module:** `public/monitor-management/` — monitor dashboard
**Mode:** Act
**Sub-session:** S4b / 4 — **sub-session cuối cùng của refactor glassmorphism**
**Plan nguồn:** `docs/plans/glassmorphism-ops-plan.md` (§6.2, §6.3) + `glassmorphism-ops-questions-resolved.md` (Q1, Q2, Q3)
**Test report:** `tests/20260916-2400-glass-s4b-charts-xterm/report.json`

---

## 1. Phạm vi

Chỉ sửa **một file**: `public/monitor-management/index.html` — phần Chart.js config và
review Xterm.

---

## 2. Chart.js — độ đọc trên nền glass

### 2.1 Grid lines

`#333333` → `rgba(255, 255, 255, 0.07)` tại **4 chỗ** (x-axis grid + border, y-axis grid +
border). Giá trị này khớp token `--chart-grid` đã cài sẵn ở S4a.

**Lý do:** `#333333` được chọn cho canvas **đục `#1e1e1e`**. Trên nền glass gradient, màu này
**biến mất hoàn toàn**. Đổi sang trắng alpha thấp để grid hiện đúng mức trên mọi nền.

### 2.2 Tick labels

`#858585` → `#9aa0a8` (1 chỗ). Khớp token `--chart-tick`.

**Lý do:** `#858585` trên nền glass tối hơn làm giảm tương phản xuống dưới mức thoải mái.

### 2.3 Legend

`#ccc` → `#e8eaed` (netChart legend). Khớp `--text-primary`.

### 2.4 Dataset fills

**9 dataset** đổi alpha **0.15 → 0.22** theo plan §6.2 mitigation 3. Ở alpha 0.15, vùng fill
gần như vô hình trên panel trong suốt.

### 2.5 Line weight

`borderWidth: 1.5` → `2` (1 chỗ) — cùng mitigation 3, giúp đường biểu đồ nổi rõ hơn trên glass.

### 2.6 Point markers — KHÔNG thêm

`point: { radius: 0 }` **giữ nguyên** theo plan §6.2 mitigation 4.

---

## 3. Tooltip — phát hiện và xử lý mâu thuẫn

**Chỉ thị 1 yêu cầu "Tooltips must have sufficient contrast."**

Nhưng khi audit, phát hiện code hiện tại:

```js
plugins: { legend: { display: false }, tooltip: { enabled: false } },
```

→ **Tooltip đang bị TẮT hoàn toàn.** Không có tooltip nào render, nên "contrast" không áp
dụng được.

Đồng thời chỉ thị 1 cũng ghi rõ **"Do NOT change chart logic or data flow"** — và bật tooltip
lên chính là **thay đổi hành vi UI**.

**Cách xử lý:** giữ `enabled: false` (không đổi hành vi, không vượt rào "no logic change"),
nhưng **cấu hình sẵn toàn bộ giá trị tương phản** để nếu sau này bật lên thì đã đúng chuẩn:

```js
tooltip: {
  enabled: false,                              // giữ nguyên — không đổi hành vi
  backgroundColor: 'rgba(10, 12, 18, 0.92)',   // nền tối gần đục
  borderColor: 'rgba(255, 255, 255, 0.18)',
  borderWidth: 1,
  titleColor: '#e8eaed',
  bodyColor: '#e8eaed',
  padding: 8,
  displayColors: false
}
```

Cách này thoả mãn **cả hai** cách đọc chỉ thị mà không phải chọn phe.

---

## 4. Accent dataset + đồng bộ màu card (Q1)

Hai dataset của memory chart (`ovMemChart`, `memChart`) đổi `#007acc` → `#4db8ff`, fill
`rgba(0,122,204,…)` → `rgba(77,184,255,…)`.

**Phát hiện phụ đáng chú ý:** card value của RAM (`ov-mem-val`, `mem-val`) vốn dùng
`#9cdcfe` trong khi **chart của nó** dùng `#007acc` — **đã lệch màu sẵn từ trước**. Sau khi
đổi chart sang `#4db8ff`, tôi đổi luôn 2 card value sang `#4db8ff` để **card khớp với đường
biểu đồ ngay bên dưới nó**. Card swap (`#a855f7`) và net (`#ce9178`) vốn đã khớp chart nên
giữ nguyên.

7 dataset còn lại giữ nguyên hue semantic: `#107c41` (CPU), `#ce9178` (download),
`#4ec9b0` (upload), `#a855f7` (swap).

---

## 5. Xterm — quyết định giữ nguyên (Q3)

**Chỉ thị 2:** "Keep the Xterm theme byte-identical unless contrast is genuinely broken."

**Kết luận: KHÔNG đổi.** Kiểm tra tương phản:

| Cặp màu | Tỷ lệ |
|---|---|
| `foreground #d4d4d4` trên `background #1e1e1e` | **~11:1** |
| Ngưỡng tối thiểu WCAG AA | 4.5:1 |

11:1 **cao gấp đôi** ngưỡng → contrast **không hề hỏng** → theo đúng chỉ thị, **không sửa**.

Theme giữ **byte-identical**:
`{ background: '#1e1e1e', foreground: '#d4d4d4', cursor: '#aeafad', selectionBackground: '#264f78' }`

- **KHÔNG** bật `allowTransparency` (0 occurrence trong file).
- Background vẫn **đục** như yêu cầu.
- Pane terminal đã có nền `--bg-glass-dark` từ S4a → canvas đục của Xterm đọc như một khung
  tối lõm xuống, không phải "hộp đặc trong panel mờ".

---

## 6. Verify — 17 PASS / 0 FAIL

### 6.1 Chart.js

| Hạng mục | Kết quả |
|---|---|
| `'#333333'` còn lại | **0** |
| `'#858585'` còn lại | **0** |
| `'#ccc'` còn lại | **0** |
| `'#007acc'` còn lại | **0** |
| grid `rgba(255,255,255,0.07)` | 4 usage (khớp token) |
| tick `#9aa0a8` | 1 |
| legend `#e8eaed` | 1 |
| tooltip block | **đã style**, `enabled: false` giữ nguyên |
| fill alpha 0.22 | **9 / 9** |
| fill còn ở 0.15 | **0** (3 giá trị 0.15 còn lại là token CSS `--ok/warn/danger-soft`) |
| `borderWidth: 2` | 1 |
| `point.radius: 0` | 1 (không đổi) |
| dataset count | **9** (không đổi) |

### 6.2 Logic không đổi (spot-check)

| Symbol | Số lần xuất hiện |
|---|---|
| `updateChartData` | 6 |
| `updateDualChartData` | 3 |
| `chart.update('none')` | 2 |
| `MAX_DATA_POINTS` | 11 |
| `data.memory.percent` | 5 |

Không đổi so với trước session.

### 6.3 Xterm

| Hạng mục | Kết quả |
|---|---|
| theme | **byte-identical** |
| `allowTransparency` | **absent** |
| background `#1e1e1e` đục | **YES** |

### 6.4 RETEST — không regression

| Hạng mục | Kết quả |
|---|---|
| **`/ws/metrics`** | PASS — nhiều frame liên tiếp; keys `cpu,memory,swap,storage,network,system,processes,docker,commandsCount,timestamp`; `cpu.usage` / `memory.percent` / `swap.percent` đều **numeric** |
| **`/ws/terminal` PTY** | PASS — gửi `echo MARKER_$((6*7))`, nhận về `MARKER_42` → **shell thật đã tính toán server-side**, không phải echo tĩnh |
| 4 UI pages | 200 / 200 / 200 / 200 |
| REST | `/api/commands` `/api/docker/containers` `/api/tasks/items` `/api/tasks/meta` `/api/tasks/projects` — **tất cả 200** |

---

## 7. Diff & phạm vi

| Chỉ số | Trước | Sau | Chênh |
|---|---|---|---|
| Tổng dòng file | 1791 | 1803 | **+12** |

Diff **rất nhỏ** vì chỉ sửa trong `commonChartOptions` (khối dùng chung cho cả 7 chart),
2 dataset literal, 1 dòng legend, và 2 attribute card value. **Không viết lại chart object nào.**

**Phạm vi:** marker riêng của S4b (`tooltip` styling, `borderWidth: 2`) **chỉ tồn tại** trong
`public/monitor-management/index.html`. Ba page còn lại có **0** occurrence của
`borderWidth: 2`. Các hit `rgba(255,255,255,0.07)` ở page khác là **token `--chart-grid` đã cài
từ S1/S2**, không phải S4b sửa.

---

## 8. Refactor glassmorphism — HOÀN TẤT

| Sub | Target | Trạng thái |
|---|---|---|
| S1 | `public/index.html` (portal) | ✅ shipped |
| S2 | `public/task-management/index.html` + `app.js` | ✅ shipped |
| S3 | `public/monitor-management/terminal.html` | ✅ shipped |
| S4a | monitor `index.html` — CSS token retro-fit | ✅ shipped |
| **S4b** | monitor Chart.js + Xterm | ✅ **shipped (session này)** |

**Toàn bộ 4 UI pages đã mang visual language "Glassmorphism Ops".**

