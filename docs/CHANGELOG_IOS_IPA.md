# Nhật ký phiên bản iOS (Capacitor IPA)

Mỗi version một mục. Các sửa chưa phát hành ghi ở "Chưa phát hành" cho tới khi được bảo "up bản mới". Spec gốc: [SPEC_IOS_CAPACITOR_IPA.md](SPEC_IOS_CAPACITOR_IPA.md).

## Chưa phát hành
- **Chạm giữa màn hình ở chế độ cuộn không ẩn/hiện header và footer** (báo lỗi từ iPhone, lúc không đọc TTS).
  - Trạng thái: **chưa sửa**, đang chờ quyết định cách làm.
  - Đã loại trừ: code chạm đã nằm trong bản build; nhánh đổi header/footer (`handleSentenceTap` trong `App.tsx`) đơn giản. Nghi cú chạm không tới được handler trong iframe epub.js trên WKWebView.
  - Đề xuất: thêm log chẩn đoán chạm vào `AudioLogModal`, sau đó sửa đúng chỗ (có thể thêm đường dự phòng `pointerup`).

## v0.1.4
- **Chỉ thấy giọng hệ thống, tab Edge/Kokoro/VieNeu bị ẩn** (báo lỗi từ iPhone, đã bật Tailscale).
  - Nguyên nhân: app iOS không có `/api/tts` cùng origin nên thăm dò health thất bại và 3 tab server bị ẩn; ô nhập địa chỉ server (`TTSServerSetting`) lại nằm trong tab Edge, nên không có chỗ nhập. Vòng luẩn quẩn.
  - Sửa: hiện `TTSServerSetting` trong tab "Trên máy" của `VoiceDrawer.tsx` và `VoiceModal.tsx` khi `serverAvailable === false`; cập nhật lời hướng dẫn trong `TTSServerSetting.tsx` nhắc địa chỉ Tailscale.
  - Cách dùng sau khi cài bản mới: mở chọn giọng → tab "Trên máy" → dán `https://<máy>.<tailnet>.ts.net` → Lưu (app tự tải lại).
  - Điều kiện phía PC: khởi động lại server để nạp CORS; `tailscale serve --bg 5173` đang chạy; muốn dùng Kokoro/VieNeu cần `server/tts_worker.py` chạy với thư viện tương ứng.
- Gộp cả bản sửa toast của v0.1.3 (build v0.1.3 bị hủy vì runner macOS xếp hàng quá lâu và đã có v0.1.4 thay thế).

## v0.1.3
- **Lỗi:** toast (thông báo) đè lên thanh trạng thái của iPhone (đồng hồ, pin).
- **Sửa:** `message.config({ top: 'calc(env(safe-area-inset-top, 0px) + 8px)' })` trong `src/App.tsx`.
- **Build:** bị hủy (runner macOS xếp hàng quá lâu); thay bằng v0.1.4.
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
