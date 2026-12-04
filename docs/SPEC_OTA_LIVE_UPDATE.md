# SPEC: Cập nhật ứng dụng iOS bằng nút (live update, không build lại IPA)

## Mục tiêu
Phần lớn thay đổi của AudioEpub là phần web (giao diện, đọc truyện, logic nghe). Ứng dụng iOS chỉ là vỏ Capacitor bọc bản web đó, nên người dùng bấm **Menu → Cập nhật ứng dụng** để tải bản web mới, không phải build và cài lại file IPA mỗi lần.

## Cách hoạt động
1. Mỗi lần gắn tag `v*`, workflow `.github/workflows/web-bundle.yml` (chạy trên Ubuntu, nhanh và không bị nghẽn runner macOS) build `dist-static` với `APP_VERSION` lấy từ tag, nén thành `AudioEpub-web-<version>.zip` (có `index.html` ở gốc) và đưa lên GitHub Releases cùng `latest.json`.
2. `latest.json`: `{ version, url, minNativeRevision }`. Địa chỉ cố định: `https://github.com/kimthi113114/audioepub/releases/latest/download/latest.json`.
3. Trong app (`src/utils/appUpdate.ts`, `src/components/AppUpdateModal.tsx`, menu trong `Navbar.tsx`): đọc `latest.json` bằng HTTP gốc của iOS (không dính CORS). Nếu `version` mới hơn `APP_VERSION` thì hiện nút **Cập nhật ngay**; plugin `@capgo/capacitor-updater` tải zip, chuyển sang bản mới và tải lại app.
4. Sau khi khởi động, app gọi `notifyAppReady()`. Nếu bản mới không gọi được trong 15 giây (lỗi nặng) thì plugin tự quay về bản trước.
5. Khi mở app, sau 4 giây app kiểm tra lặng lẽ một lần. Nếu có bản mới, nút menu hiện chấm xanh.

Plugin chạy chế độ thủ công: `autoUpdate: false`, `statsUrl: ''`. Không có gì được gửi tới dịch vụ đám mây của Capgo.

## Khi nào vẫn phải cài lại IPA
Khi đổi **phần native**: code Swift (`AudioSessionKeeper`), Info.plist, icon, thêm hay nâng plugin Capacitor.
- `package.json` có trường `nativeRevision` (số nguyên). Khi một bản web cần phần native mới thì **tăng số này**.
- CI ghi số đó vào IPA dưới dạng `CFBundleShortVersionString = 1.0.<nativeRevision>` (`scripts/patch-ios-audio.mjs`).
- `latest.json` mang `minNativeRevision`. Nếu vỏ trong máy cũ hơn, app **không** cài bản web mới mà báo "cần cài lại file IPA".
- IPA mới cài lên (khác `nativeRevision`) tự bắt đầu từ bản web trong IPA (`resetWhenUpdate: true`).

## Giới hạn và lưu ý
- **Chứng chỉ ký miễn phí vẫn hết hạn sau 7 ngày**: vẫn phải ký lại app mỗi tuần (AltStore/SideStore tự làm mới được khi iPhone cùng mạng với máy chạy AltServer). Nút cập nhật không thay việc đó.
- Cần đúng **một lần** cài IPA có plugin (từ `v0.2.0` trở đi) thì mới dùng được nút.
- Dữ liệu (sách, dấu trang, cài đặt) giữ nguyên qua các lần cập nhật (origin không đổi).
- Zip tải từ GitHub qua HTTPS; chưa kiểm tra checksum riêng.
- Chỉ có tác dụng trong ứng dụng iOS. Bản web/PWA tự có bản mới khi tải lại trang; menu không hiện mục này.
- Trong bản dev (`npm run dev`), `APP_VERSION` là `<version>-dev`.

## Tiêu chí chấp nhận
1. `npm run build:static` với `APP_VERSION=x.y.z` đưa `x.y.z` vào bundle; zip có `index.html` ở gốc (đã kiểm tra trên máy).
2. Workflow `web-bundle.yml` tạo Release có `AudioEpub-web-<version>.zip` và `latest.json`; workflow IPA đính IPA vào cùng Release.
3. Trên iPhone (cần IPA có plugin): Menu → Cập nhật ứng dụng → "Kiểm tra" báo đúng "mới nhất" hoặc "có bản mới"; "Cập nhật ngay" tải và tải lại app, phiên bản hiển thị đổi, sách và cài đặt còn nguyên.
4. Bản có `minNativeRevision` lớn hơn `nativeRevision` của IPA hiện tại hiện cảnh báo "cần cài lại IPA" và không tự cài.
5. Bản web hỏng (không gọi `notifyAppReady`) tự quay về bản trước.

## Chưa kiểm chứng (cần thử trên máy thật)
Toàn bộ luồng tải và chuyển bundle trên iOS thật (mục 3 và 5); việc `cap sync` đưa plugin vào dự án Xcode trên CI.
