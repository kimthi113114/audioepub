# Nhật ký phiên bản iOS (Capacitor IPA)

Mỗi version một mục. Các sửa chưa phát hành ghi ở "Chưa phát hành" cho tới khi được bảo "up bản mới". Spec gốc: [SPEC_IOS_CAPACITOR_IPA.md](SPEC_IOS_CAPACITOR_IPA.md).

## Chưa phát hành
(trống)

## v0.1.5
- **Chạm giữa màn hình ở chế độ cuộn không ẩn/hiện header và footer; muốn ẩn luôn player** (báo lỗi từ iPhone; chế độ lật trang vẫn đúng).
  - Nguyên nhân (tái hiện được bằng Playwright WebKit giả lập iPhone): epub.js tạo iframe chương với `sandbox="allow-same-origin"` (không có `allow-scripts`). WebKit **không chạy** bất kỳ listener nào gắn vào tài liệu của iframe đó, kể cả listener do trang cha gắn, nên mọi cú chạm/nhấn giữ trong iframe không bao giờ tới `handleTap`. Chrome/Edge thì chạy bình thường nên kiểm thử Chromium không thấy. Chế độ lật trang đúng vì dùng lớp phủ ở trang cha.
  - Sửa: trên thiết bị cảm ứng (`@media (pointer: coarse)`) iframe chương ở chế độ cuộn đặt `pointer-events: none` (index.css); cú chạm/nhấn giữ được xử lý ở khung bao ngoài trong `ReaderView.tsx`, tìm câu dưới ngón tay bằng `sentenceAtPoint` (nhấn đúp để nhảy câu và nhấn giữ vẫn hoạt động). Cuộn dọc gốc vẫn do `.epub-container` đảm nhiệm. Máy tính (chuột) giữ nguyên.
  - Mini-player trên điện thoại cũng ẩn/hiện cùng header/footer (`App.tsx`); mở bảng player đầy đủ thì player luôn hiện.
  - Đánh đổi: trên điện thoại ở chế độ cuộn không bôi đen chọn chữ trong sách được.
  - Kiểm thử: WebKit giả lập iPhone chạm giữa ẩn rồi hiện lại (trước sửa: không đổi); `scripts/qa-mobile-recovery.cjs` (Edge) đạt toàn bộ; đã bỏ khẳng định "iframe nhận touchend" vì kiểm tra cơ chế cũ, giữ nguyên các khẳng định về hành vi.
  - Chưa kiểm chứng trên iPhone thật, và chưa thử hành vi player ẩn khi đang đọc.
- **Chữ chạy dưới thanh trạng thái; cần cài đặt padding** (báo lỗi từ iPhone).
  - Sửa: vùng đọc luôn bắt đầu dưới thanh trạng thái (`paddingTop: var(--sat)` ở khung đọc trong `ReaderView.tsx`); thêm 3 cài đặt trong "Hiển thị": **Lề trái/phải** (8–64 px), **Lề trên** (0–80 px), **Lề dưới** (16–160 px), lưu trong `useSettingsStore` (`paddingX`, `paddingTop`, `paddingBottom`, có `clamp` khi nạp) và áp vào sách qua `rendition.themes.override('padding', …)`.
  - Mặc định giữ như cũ (24 / 24 / 64 px).
- **Icon app vẫn là icon mặc định của Capacitor.**
  - Nguyên nhân: CI sinh mới project iOS mỗi lần build nên dùng icon mẫu.
  - Sửa: `scripts/make-ios-icon.mjs` vẽ `public/favicon.svg` thành PNG 1024×1024 không alpha, không bo góc (iOS tự bo) và ghi đè `AppIcon-512@2x.png`; thêm bước "Set app icon" vào workflow. Dùng `sharp` (đang có sẵn như thư viện phụ thuộc gián tiếp).
- **CORS cho yêu cầu POST từ app iOS:** thêm `server.cors: true` vào `vite.config.ts` (Vite mặc định chỉ cho origin localhost và trả lời `OPTIONS` trước middleware của app, nên POST từ `capacitor://localhost` có thể bị chặn). Phía PC, không cần build IPA. Đã kiểm chứng bằng `curl -X OPTIONS https://novel.tail356389.ts.net/api/tts` với `Origin: capacitor://localhost`: trả 204 kèm `Access-Control-Allow-Origin: *`.

## v0.1.4
- **Chỉ thấy giọng hệ thống, tab Edge/Kokoro/VieNeu bị ẩn** (báo lỗi từ iPhone, đã bật Tailscale).
  - Nguyên nhân: app iOS không có `/api/tts` cùng origin nên thăm dò health thất bại và 3 tab server bị ẩn; ô nhập địa chỉ server (`TTSServerSetting`) lại nằm trong tab Edge, nên không có chỗ nhập. Vòng luẩn quẩn.
  - Sửa: hiện `TTSServerSetting` trong tab "Trên máy" của `VoiceDrawer.tsx` và `VoiceModal.tsx` khi `serverAvailable === false`; cập nhật lời hướng dẫn trong `TTSServerSetting.tsx` nhắc địa chỉ Tailscale.
  - Cách dùng sau khi cài bản mới: mở chọn giọng → tab "Trên máy" → dán `https://<máy>.<tailnet>.ts.net` → Lưu (app tự tải lại).
  - Điều kiện phía PC: khởi động lại server để nạp CORS; `tailscale serve --bg 5173` đang chạy; muốn dùng Kokoro/VieNeu cần `server/tts_worker.py` chạy với thư viện tương ứng.
- Gộp cả bản sửa toast của v0.1.3 (build v0.1.3 thất bại vì không cấp được runner macOS, v0.1.4 thay thế).

## v0.1.3
- **Lỗi:** toast (thông báo) đè lên thanh trạng thái của iPhone (đồng hồ, pin).
- **Sửa:** `message.config({ top: 'calc(env(safe-area-inset-top, 0px) + 8px)' })` trong `src/App.tsx`.
- **Build:** thất bại, GitHub không cấp được runner macOS sau 15 phút; thay bằng v0.1.4.
- Ghi chú: tag này tạo trước khi có quy trình "chỉ build khi được bảo".

## v0.1.2
- **Lỗi:** `vite build` trên CI hỏng vì `patch-piper.js` (regex) tạo JavaScript sai cú pháp trên gói Piper gốc từ npm.
- **Sửa:** đưa 3 file Piper đã vá (v1.0.5) vào `scripts/piper-patched/`; `scripts/patch-piper.js` chép đè khi `postinstall`.
- **Build:** thành công, ra `AudioEpub.ipa` (khoảng 5 MB) có `UIBackgroundModes: audio`, bundle id `com.kimthi.audioepub`. Đây là IPA đầu tiên.

## v0.1.1
- **Lỗi:** `tsc` báo thiếu `speakerId` trong kiểu `InferenceConfig` của Piper trên bản cài sạch.
- **Sửa:** vá thêm file `.d.ts` trong `patch-piper.js`.
- **Build:** runner macOS arm64 không được cấp (hết dung lượng), job bị hủy; bản này cũng còn lỗi patch regex nên được thay bằng v0.1.2.

## v0.1.0
- Thêm Capacitor iOS (`capacitor.config.ts`, appId `com.kimthi.audioepub`), workflow `.github/workflows/ios-ipa.yml`, `scripts/patch-ios-audio.mjs` (audio nền: `UIBackgroundModes` và `AVAudioSession` `.playback`), CORS cho `/api/tts`.
- **Build:** lỗi `tsc` (thiếu `speakerId`), xem v0.1.1.
