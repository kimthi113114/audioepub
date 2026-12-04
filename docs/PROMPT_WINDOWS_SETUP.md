# Prompt cài backend AudioEpub lên máy Windows (không Docker, không cần cài đặt)

Dán đoạn trong khung dưới đây cho Claude chạy trên máy Windows kia. Backend là một gói giải nén sẵn (`AudioEpub-Server-win-x64.zip`, khoảng 250 MB) có Node, Python và giọng VieNeu bên trong, tải tại bản phát hành `server-win-1` của GitHub. Claude không tự đăng nhập Tailscale được: nó sẽ đưa cho bạn một đường dẫn để bạn bấm.

````text
Bạn đang chạy trên một máy Windows (x64). Hãy cài và chạy backend giọng đọc của app AudioEpub, rồi cho tôi địa chỉ HTTPS qua Tailscale. Máy này KHÔNG có Docker và không được cài Docker: dùng gói giải nén sẵn bên dưới, không cần quyền quản trị. Làm lần lượt trong PowerShell, mỗi bước kiểm tra kết quả trước khi sang bước sau, và báo cáo bằng tiếng Việt. Hỏi tôi trước khi làm bất cứ việc gì ngoài danh sách này (ví dụ sửa tường lửa, mở cổng ra Internet, cài thêm phần mềm).

1. Kiểm tra máy: phiên bản Windows (`[Environment]::OSVersion`, `(Get-CimInstance Win32_OperatingSystem).Caption`), số nhân CPU (`Get-CimInstance Win32_Processor | Select Name,NumberOfCores,NumberOfLogicalProcessors`), RAM trống (`(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB` GB), ổ đĩa trống ở nơi sẽ cài. Cần ít nhất khoảng 6 GB RAM trống và 10 GB ổ đĩa trống. Nếu thiếu thì dừng và báo tôi.

2. Tải và giải nén gói (không cần quyền quản trị), vào thư mục `$env:USERPROFILE\AudioEpubServer` (hỏi tôi nếu muốn đặt chỗ khác):
   $zip = "$env:TEMP\AudioEpub-Server-win-x64.zip"
   Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/kimthi113114/audioepub/releases/download/server-win-1/AudioEpub-Server-win-x64.zip" -OutFile $zip
   Unblock-File $zip
   Expand-Archive -Path $zip -DestinationPath $env:USERPROFILE -Force
   (gói giải nén ra thư mục con `AudioEpub-Server`; đổi tên thành `AudioEpubServer` nếu cần). Kiểm tra có `start.bat`, `runtime\node\node.exe`, `runtime\python\python.exe`. Nếu chính sách bảo mật chặn chạy các file này, báo tôi ngay kèm thông báo lỗi, đừng cố vượt qua.

3. Chạy server: `Start-Process cmd.exe -ArgumentList '/c','call "<đường dẫn đầy đủ>\start.bat"'` (luôn dùng đường dẫn đầy đủ). Lần đầu nó tải mô hình giọng VieNeu (khoảng 4 GB) từ Hugging Face vào thư mục `data\hf` nên mất vài phút đến vài chục phút. Theo dõi bằng cách gọi lặp `curl.exe -s http://127.0.0.1:8080/api/tts?health=1` cho tới khi trả JSON có `"worker":true` và `"vieneu_ready":true` (cửa sổ start.bat in ra "worker ... is ready"). Nếu sau 30 phút vẫn chưa sẵn sàng, đọc cửa sổ start.bat, báo tôi lỗi cụ thể.

4. Kiểm tra backend cục bộ: gửi thử một yêu cầu Edge và một yêu cầu VieNeu (POST JSON `{"text":"Xin chào","voice":"vi-VN-HoaiMyNeural","engine":"edge"}` và `{"text":"Xin chào","voice":"vieneu:Trúc Ly","engine":"vieneu","mode":"v3turbo"}` tới `http://127.0.0.1:8080/api/tts`, ví dụ bằng `Invoke-WebRequest -Method Post -ContentType application/json -Body ...`), báo mã trả về và thời gian của từng yêu cầu. Kiểm tra CORS: `curl.exe -i -X OPTIONS http://127.0.0.1:8080/api/tts -H "Origin: capacitor://localhost" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"` phải có `Access-Control-Allow-Origin: *`.
   Đo thông lượng: `& "<thư mục>\runtime\python\python.exe" "<thư mục>\app\bench.py"` (mất vài phút). Báo nguyên văn kết quả. Chuẩn cần đạt: VieNeu Turbo từ 2.2 lần thời gian thực trở lên thì nghe được ở tốc độ 2.0. Nếu thấp hơn, đừng tự đổi cấu hình: gửi cho tôi kết quả kèm số nhân CPU, RAM trống và nói máy này là máy vật lý hay máy ảo.

5. Cài Tailscale nếu chưa có (kiểm tra `tailscale version`). Nếu chưa có, hỏi tôi rồi tải bộ cài chính thức ở https://tailscale.com/download/windows (hoặc `winget install --id Tailscale.Tailscale -e` nếu có winget). Sau đó chạy `tailscale up --hostname=<TÊN>`. Hỏi tôi muốn đặt TÊN máy là gì (gợi ý: `tts`; nếu máy khác trong mạng đã dùng tên đó thì Tailscale sẽ thêm hậu tố `-1`). Lệnh này in ra một đường dẫn đăng nhập: đưa nguyên đường dẫn cho tôi, chờ tôi báo đã đăng nhập xong rồi tiếp tục. Không tự nhập mật khẩu hay mã thay tôi. Nhắc tôi bật HTTPS cho tailnet nếu chưa bật: trang quản trị Tailscale > DNS > mục HTTPS Certificates > Enable HTTPS. Kiểm tra `tailscale status` và lấy DNSName của máy (`tailscale status --json`, trường Self.DNSName).
   Nếu `tailscale status` cứ hiện "Starting", "NoState" hoặc "logged out" quá 1 phút: chạy `curl.exe -4 -s -m 10 -o NUL -w "%{http_code}\n" https://controlplane.tailscale.com/key?v=148` và so với `curl.exe -4 -s -m 10 -o NUL -w "%{http_code}\n" https://login.tailscale.com/key?v=148`. Nếu cái đầu treo (000) còn cái sau trả 200 thì mạng đang chặn tên miền máy chủ điều khiển của Tailscale: báo tôi kết quả, đừng tự đổi cấu hình Tailscale.

6. Công bố qua Tailscale chỉ trong tailnet (KHÔNG dùng `tailscale funnel`, không mở cổng ra Internet): `tailscale serve --bg 8080`. Nếu phiên bản Tailscale báo sai cú pháp thì đọc `tailscale serve --help` và dùng cú pháp đúng để chuyển HTTPS cổng 443 vào `http://127.0.0.1:8080`. Kiểm tra bằng `tailscale serve status`. Server chỉ nghe ở 127.0.0.1 nên không cần mở tường lửa.

7. Kiểm tra qua HTTPS: `curl.exe -s https://<DNSName của máy>/api/tts?health=1` (bỏ dấu chấm cuối của DNSName).

8. Hỏi tôi có muốn server tự chạy mỗi khi đăng nhập Windows không; nếu có thì chạy `autostart-on.bat` trong thư mục gói (tắt bằng `autostart-off.bat`). Dừng server bằng `stop-server.bat`.

9. Báo cáo cho tôi: (a) địa chỉ HTTPS cuối cùng (ví dụ https://tts.tailXXXX.ts.net); (b) kết quả health, thời gian Edge và VieNeu, kết quả bench; (c) cách cập nhật sau này: chạy `stop-server.bat`, tải gói mới ở trang Releases của kho `kimthi113114/audioepub` (bản phát hành tên bắt đầu bằng `server-win-`), giải nén đè lên nhưng GIỮ thư mục `data` (chứa mô hình đã tải); (d) mọi cảnh báo hoặc việc tôi cần làm tiếp. Tôi sẽ dán địa chỉ HTTPS vào app: Menu > Giọng đọc > tab "Trên máy" > ô địa chỉ máy chủ.
````

## Ghi chú cho người dùng
- Địa chỉ trong app phải là địa chỉ của **máy Windows kia** (khác `novel.tail356389.ts.net` của máy hiện tại), trừ khi bạn đặt lại tên cho khớp.
- Đã thử gói này trên máy hiện tại (giải nén ra thư mục khác, chạy bằng `start.bat`): lên sẵn sàng sau 16 giây khi đã có mô hình; VieNeu Turbo **2,39 lần** thời gian thực, Nano **3,77 lần** (máy 8 nhân vật lý). Máy kia chậm hơn thì kết quả thấp hơn; script `bench.py` sẽ cho biết.
- Gói chạy trực tiếp trên Windows nên không dính độ chậm của Docker Desktop (Turbo trong Docker Desktop chỉ khoảng 0,5 lần).
- Trường hợp máy Linux có Docker vẫn dùng được [PROMPT_UBUNTU_SETUP.md](PROMPT_UBUNTU_SETUP.md).
- Cách tự đóng gói lại: `node scripts/build-win-server.mjs` (cần Python 3.11 trên máy build), rồi `gh release create server-win-<số> ... --prerelease`.
