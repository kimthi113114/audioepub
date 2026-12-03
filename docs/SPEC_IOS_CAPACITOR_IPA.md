# SPEC: Đóng gói iOS bằng Capacitor + GitHub Actions (IPA không ký)

## Bối cảnh
AudioEpub là web app React DOM nên không chạy được trong Expo Go. Dùng Capacitor để bọc bản static (`dist-static`) thành app iOS native. File `.ipa` chưa ký được build miễn phí trên GitHub Actions (repo public `kimthi113114/audioepub`). Người dùng tự cài IPA lên iPhone, ký lại bằng Apple ID miễn phí (Sideloadly / AltStore / SideStore).

- appId: `com.kimthi.audioepub`, appName: `AudioEpub`
- Giọng server (Edge / Kokoro / VieNeu) gọi qua Tailscale HTTPS. URL do người dùng nhập trong phần cài đặt giọng đọc (`setTtsApiBase` trong `src/utils/apiBase.ts`).

## Phạm vi
**Trong phạm vi**
- Thêm Capacitor iOS. Thư mục `ios/` được sinh trong CI, không commit.
- Workflow build IPA không ký và upload artifact.
- Bật audio nền (`UIBackgroundModes = audio`).
- CORS cho `/api/tts` để origin `capacitor://localhost` gọi được.

**Ngoài phạm vi**: Android, ký số, App Store/TestFlight, viết lại UI.

## Thiết kế
| File | Nội dung |
|---|---|
| `package.json` | `@capacitor/core` (dependency); `@capacitor/cli`, `@capacitor/ios` (devDependency) |
| `capacitor.config.ts` | appId, appName, `webDir: dist-static`, `ios.contentInset: never` |
| `.github/workflows/ios-ipa.yml` | Chạy bằng `workflow_dispatch` hoặc tag `v*`, trên `macos-latest`: `npm ci` → `npm run build:static` → `cap add ios` + `cap sync ios` → PlistBuddy thêm `UIBackgroundModes: audio` → `xcodebuild archive` (`CODE_SIGNING_ALLOWED=NO`, tự nhận workspace hoặc project) → zip `Payload/App.app` thành `AudioEpub.ipa` → `upload-artifact` |
| `scripts/patch-ios-audio.mjs` | Chạy trong CI sau `cap add ios`: thêm `UIBackgroundModes: audio` (PlistBuddy) và chèn `AudioSessionKeeper` vào `AppDelegate.swift` (category `.playback`, kích hoạt lúc khởi động, kích hoạt lại sau gián đoạn và khi app active). Báo lỗi và dừng build nếu template Capacitor đổi |
| `.gitignore` | `ios/`, `android/` |
| `server/ttsMiddleware.js`, `server.cjs` | CORS cho `/api/tts`: `Access-Control-Allow-Origin: *`, Methods `GET, POST, OPTIONS`, Headers `Content-Type`; `OPTIONS` trả 204. Hai file phải giữ đồng bộ |

## Yêu cầu: nghe ổn định khi ở nền (khóa màn hình / chuyển app)

**Hiện trạng**: `src/hooks/useTTS.ts` đã có vòng audio im lặng (`silentAudio`), MediaSession, `navigator.audioSession` và khôi phục khi `visibilitychange`. Trong app Capacitor, các cơ chế này chạy trên WKWebView và cần thêm phần native.

**Thiết kế**
1. `UIBackgroundModes = audio` trong Info.plist (đã có trong workflow).
2. Đặt `AVAudioSession` category `.playback` và `setActive(true)` ngay khi app khởi động. Workflow chèn vài dòng Swift vào `ios/App/App/AppDelegate.swift` bằng `sed`. Nhờ đó audio phát được khi gạt công tắc im lặng và khi khóa màn hình, không phụ thuộc việc WebKit tự chọn category.
3. Xử lý gián đoạn: lắng nghe `AVAudioSession.interruptionNotification` (cuộc gọi, Siri, báo thức) và kích hoạt lại session khi gián đoạn kết thúc (cũng chèn trong AppDelegate).
4. JS không bị treo khi ở nền: đường phát chính là `new Audio` (Edge / Kokoro / VieNeu / Piper) cộng vòng im lặng. Rà soát chỗ chuyển câu và chuyển chương trong `useTTS.ts` để không có khoảng trống mà audio dừng hẳn. Kết quả rà soát: app dùng một phần tử `neuralAudio` duy nhất cho mọi câu, kèm vòng `silentAudio` và các handler `pause`/`visibilitychange` khôi phục, nên không cần sửa `useTTS.ts`.
5. Giọng `system` (Web Speech): `speechSynthesis` trong WKWebView thường dừng khi app xuống nền. Đây là **giới hạn đã biết**. Khi nghe nền, dùng engine server (Edge / Kokoro / VieNeu) hoặc Piper. Native TTS (`AVSpeechSynthesizer` qua plugin) nằm ngoài phạm vi, chỉ làm nếu bạn yêu cầu.

**Giới hạn**: không thể đảm bảo tuyệt đối nếu chưa thử trên iPhone thật. Spec chỉ đảm bảo đủ điều kiện kỹ thuật, còn kết quả xác nhận bằng checklist bên dưới.

## Tiêu chí chấp nhận
1. `npx tsc -b`, `npm run lint`, `npm run build:static` chạy sạch.
2. `curl -i -X OPTIONS http://localhost:5173/api/tts` trả 204 kèm header CORS. `/api/tts?health=1` vẫn hoạt động.
3. Workflow chạy thành công trên GitHub. Artifact `AudioEpub-ipa` chứa `AudioEpub.ipa`, giải nén có `Payload/App.app`.
4. Cài bằng Sideloadly/AltStore. Mở app, đọc EPUB, nhập URL Tailscale HTTPS, nghe TTS.
5. Checklist nghe nền trên iPhone thật (dùng engine server hoặc Piper):
   - Khóa màn hình, nghe liên tục 10 phút, không bị dừng.
   - Chuyển sang app khác, audio vẫn chạy.
   - Qua hết chương khi đang ở nền, app tự sang chương kế tiếp và vẫn phát.
   - Gạt công tắc im lặng, vẫn nghe được.
   - Có cuộc gọi hoặc báo thức rồi quay lại, audio tiếp tục (hoặc hiện nút Play trên màn hình khóa).
   - Đổi Wi-Fi sang 4G, phát tiếp theo cơ chế khôi phục có sẵn.
   - Nút điều khiển trên màn hình khóa (play/pause/next) hoạt động.

## Rủi ro
- Capacitor 9.x có thể dùng SPM thay CocoaPods. Lần chạy workflow đầu có thể cần chỉnh.
- Bản static không có thư mục `onnx/` nên giọng Piper offline có thể không chạy trong app. Giọng server qua Tailscale thì ổn.
- Audio nền trong WKWebView cần thử trên máy thật.
- Giọng `system` (Web Speech) không đáng tin khi ở nền, xem mục yêu cầu nghe nền.
- Chèn Swift vào `AppDelegate.swift` bằng `sed` phụ thuộc template của Capacitor. Nếu template đổi, bước này cần chỉnh.
- CORS `*` chấp nhận được vì server chỉ truy cập được qua Tailscale. Có thể siết theo origin sau.
- Bản ký miễn phí hết hạn sau 7 ngày (phía người dùng, ngoài repo).
