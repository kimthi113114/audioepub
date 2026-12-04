# Prompt cài backend AudioEpub lên máy Ubuntu

Dán đoạn trong khung dưới đây cho Claude chạy trên máy Ubuntu. Image: `kimthi2610/audioepub-tts` (Docker Hub). Claude không tự đăng nhập Tailscale được: nó sẽ đưa cho bạn một đường dẫn để bạn bấm đăng nhập.

````text
Bạn đang chạy trên một máy Ubuntu (x86_64). Hãy cài và chạy backend giọng đọc của app AudioEpub, rồi cho tôi địa chỉ HTTPS qua Tailscale. Làm lần lượt, mỗi bước kiểm tra kết quả trước khi sang bước sau, và báo cáo bằng tiếng Việt. Hỏi tôi trước khi làm bất cứ việc gì ngoài danh sách này (ví dụ sửa tường lửa, mở cổng ra Internet).

1. Kiểm tra máy: `lsb_release -a`, `uname -m` (cần x86_64), `nproc`, `free -h`, dung lượng ổ trống (`df -h /`). Cần ít nhất khoảng 6 GB RAM trống và 12 GB ổ đĩa. Nếu thiếu thì dừng và báo tôi.

2. Cài Docker Engine từ kho apt chính thức của Docker (https://docs.docker.com/engine/install/ubuntu/): thêm khoá GPG và kho `download.docker.com`, cài `docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin`. Thêm user hiện tại vào nhóm `docker` (nhắc tôi đăng nhập lại hoặc dùng `newgrp docker`). Kiểm tra bằng `docker run --rm hello-world`.

3. Cài Tailscale bằng script chính thức: `curl -fsSL https://tailscale.com/install.sh | sh`. Sau đó chạy `sudo tailscale up --hostname=<TÊN>`. Hỏi tôi muốn đặt TÊN máy là gì (gợi ý: `tts`; lưu ý nếu máy cũ đang dùng tên đó thì Tailscale sẽ thêm hậu tố `-1`). Lệnh này in ra một đường dẫn đăng nhập: hãy đưa nguyên đường dẫn cho tôi, chờ tôi báo đã đăng nhập xong rồi tiếp tục. Không tự nhập mật khẩu hay mã thay tôi.
   Nhắc tôi bật HTTPS cho tailnet nếu chưa bật: trang quản trị Tailscale > DNS > mục HTTPS Certificates > Enable HTTPS. Kiểm tra `tailscale status` và `tailscale status --json | grep -i DNSName`.

4. Tạo thư mục `~/audioepub-tts` và file `compose.yml` trong đó với nội dung:
   services:
     tts:
       image: kimthi2610/audioepub-tts:latest
       container_name: audioepub-tts
       restart: unless-stopped
       ports:
         - "127.0.0.1:8080:8080"
       volumes:
         - hf-cache:/data/hf
       environment:
         TTS_WORKERS: "2"
         VIENEU_PRELOAD: "v3turbo"
   volumes:
     hf-cache:
   Rồi chạy `docker compose pull` và `docker compose up -d`. Lần đầu container tải model giọng (vài GB) nên mất vài phút: theo dõi bằng `docker compose logs -f --tail=50` và `docker inspect --format '{{.State.Health.Status}}' audioepub-tts` cho tới khi `healthy`. Nếu máy chỉ có ít hơn 8 nhân CPU hoặc dưới 6 GB RAM trống, hãy hỏi tôi trước khi đổi `TTS_WORKERS` thành 1 hoặc `VIENEU_PRELOAD` thành `v3nano`.

5. Kiểm tra backend cục bộ: `curl -s http://127.0.0.1:8080/api/tts?health=1` phải trả JSON có `"worker":true` và `"vieneu_ready":true`. Gửi thử một yêu cầu Edge và một yêu cầu VieNeu (POST JSON `{"text":"Xin chào","voice":"vi-VN-HoaiMyNeural","engine":"edge"}` và `{"text":"Xin chào","voice":"vieneu:Trúc Ly","engine":"vieneu","mode":"v3turbo"}` tới `http://127.0.0.1:8080/api/tts`), báo mã trả về và thời gian của từng yêu cầu. Kiểm tra CORS: `curl -i -X OPTIONS http://127.0.0.1:8080/api/tts -H "Origin: capacitor://localhost" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"` phải có `Access-Control-Allow-Origin: *`.

   Sau đó đo thông lượng: `docker exec audioepub-tts python /app/docker/bench.py` (mất vài phút). Báo nguyên văn kết quả. Chuẩn cần đạt: VieNeu Turbo từ 2.2 lần thời gian thực trở lên thì nghe được ở tốc độ 2.0. Nếu thấp hơn, đừng tự đổi cấu hình: gửi cho tôi kết quả kèm `nproc`, `lscpu | grep -E 'Model name|Thread|Core|Socket'`, và nói máy này là máy vật lý hay máy ảo (`systemd-detect-virt`).

6. Công bố qua Tailscale chỉ trong tailnet (KHÔNG dùng `tailscale funnel`, không mở cổng ra Internet): `sudo tailscale serve --bg --https=443 http://127.0.0.1:8080`. Nếu phiên bản Tailscale báo sai cú pháp thì đọc `tailscale serve --help` và dùng cú pháp đúng. Kiểm tra bằng `tailscale serve status`.

7. Kiểm tra qua HTTPS: `curl -s https://<DNSName của máy>/api/tts?health=1` (bỏ dấu chấm cuối của DNSName).

8. Báo cáo cho tôi: (a) địa chỉ HTTPS cuối cùng (ví dụ https://tts.tailXXXX.ts.net); (b) kết quả health, thời gian Edge và VieNeu; (c) cách cập nhật sau này: `cd ~/audioepub-tts && docker compose pull && docker compose up -d`; (d) mọi cảnh báo hoặc việc tôi cần làm tiếp. Tôi sẽ dán địa chỉ HTTPS vào app: Menu > Giọng đọc > tab "Trên máy" > ô địa chỉ máy chủ.
````

## Ghi chú cho người dùng
- Địa chỉ trong app phải là địa chỉ của **máy Ubuntu mới** (khác `novel.tail356389.ts.net` của máy Windows), trừ khi bạn tắt máy cũ và đặt lại tên `novel` cho máy mới.
- Image chạy bằng CPU. Máy có GPU NVIDIA chưa được tận dụng.
- Cập nhật backend: build và đẩy lại image (xem [SPEC_BACKEND_DOCKER.md](SPEC_BACKEND_DOCKER.md)), rồi trên Ubuntu chạy `docker compose pull && docker compose up -d`.
