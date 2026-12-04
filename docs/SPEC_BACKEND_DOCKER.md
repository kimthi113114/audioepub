# SPEC: Backend giọng đọc chạy bằng Docker (máy Ubuntu riêng)

## Mục tiêu
Chạy backend `/api/tts` (giọng Edge và VieNeu) trên một máy Ubuntu khác, công bố qua Tailscale HTTPS, để app iOS dùng mà không phụ thuộc máy Windows đang chạy Vite.

## Thành phần
- Image Docker Hub: **`kimthi2610/audioepub-tts`** (`:latest` và `:<phiên bản>`), chạy CPU, nền `node:24-bookworm-slim` + Python 3.11 (venv `/opt/venv`).
- `docker/Dockerfile`: cài `torch==2.14.1` bản CPU, `vieneu==3.8.3`, `fastapi`, `uvicorn`, `soundfile`, `numpy`; Node chỉ cần `msedge-tts`. Chạy bằng user `node`.
- `docker/server.mjs`: máy chủ độc lập dùng lại `server/ttsMiddleware.js` (cùng nhóm worker, CORS, cache, health như bản Vite). Có thể phục vụ thêm bản web tĩnh nếu đặt `STATIC_DIR`.
- `docker/compose.yml`: một dịch vụ, cổng chỉ mở ở `127.0.0.1:8080` (để `tailscale serve` công bố), volume `hf-cache` giữ model VieNeu.
- `.dockerignore`: chỉ đưa vào image những file backend cần.
- Hướng dẫn cài trên Ubuntu cho Claude: [PROMPT_UBUNTU_SETUP.md](PROMPT_UBUNTU_SETUP.md).

## Cấu hình (biến môi trường)
`PORT` (8080), `TTS_WORKERS` (2), `TTS_THREADS` (mặc định: số nhân vật lý / số worker), `VIENEU_PRELOAD` (`v3turbo`; `v3nano` hoặc `none`), `HF_HOME` (`/data/hf`).
Hai worker, mỗi worker khoảng 1,3 GB RAM sau khi nạp model: VieNeu Turbo đạt khoảng 2,5 lần thời gian thực trên 8 nhân vật lý (một worker chỉ khoảng 1,4 lần).

## Build và đẩy
```
docker build -f docker/Dockerfile -t kimthi2610/audioepub-tts:latest -t kimthi2610/audioepub-tts:<phiên bản> .
docker push kimthi2610/audioepub-tts:latest
docker push kimthi2610/audioepub-tts:<phiên bản>
```
Trên Ubuntu cập nhật bằng `docker compose pull && docker compose up -d`.

## Tiêu chí chấp nhận
1. Container lên trạng thái `healthy`; `/api/tts?health=1` trả `worker:true`, `vieneu_ready:true`.
2. Yêu cầu Edge và VieNeu trả 200 qua cổng 8080; engine Kokoro trả 400.
3. `OPTIONS /api/tts` với `Origin: capacitor://localhost` có `Access-Control-Allow-Origin: *`.
4. Sau `tailscale serve`, app iOS nhập địa chỉ HTTPS của máy Ubuntu ở tab "Trên máy" thì hiện tab Edge/VieNeu và nghe được.

## Giới hạn và lưu ý
- Chỉ CPU; GPU NVIDIA chưa được tận dụng.
- Lần chạy đầu container tải model VieNeu từ Hugging Face (vài GB, vài phút); sau đó nằm trong volume.
- Repo Docker Hub mới tạo mặc định là công khai (image chỉ chứa mã backend của dự án và thư viện, không có khoá hay dữ liệu cá nhân); có thể chuyển sang riêng tư trong cài đặt Docker Hub.
- Chỉ bản `linux/amd64`.
- Cache âm thanh nằm trong RAM của tiến trình Node (mất khi khởi động lại container).
