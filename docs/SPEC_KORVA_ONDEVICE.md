# SPEC: Giọng KorvaTTS chạy trên máy (không cần server)

Quyết định: dùng **KorvaTTS** (`dogenthq/KorvaTTS`, Apache-2.0, 99M tham số, 10 giọng, 44,1 kHz) làm giọng offline chính. Nghiên cứu và so sánh các model khác nằm ở [SPEC_LOCAL_VOICES.md](SPEC_LOCAL_VOICES.md).

## Cách hoạt động
Mô hình gồm 4 tệp ONNX (khoảng 382 MB cả bộ, gồm 10 tệp giọng): `duration_predictor`, `text_encoder`, `vector_estimator`, `vocoder`. Mã suy luận gốc bằng Python (khoảng 650 dòng) đã được chuyển sang TypeScript trong `src/services/local/`:

| File | Vai trò |
|---|---|
| `korvaText.ts` | Chuẩn hóa văn bản (NFKD, thay ký tự), cắt câu, đổi ký tự sang mã số theo `unicode_indexer.json` |
| `korvaPipeline.ts` | `KorvaSynth`: duration → text encoder → vòng lặp `steps` lần `vector_estimator` trên nhiễu Gauss (hạt giống cố định được) → vocoder |
| `korvaAudio.ts` | Bỏ tiếng nổ ở đuôi, làm mờ cuối, ghép câu, mã hóa WAV 16-bit |
| `korvaManifest.ts` | Danh mục 16 tệp với kích thước và SHA-256, ghim đúng phiên bản (`e5c8c218…`) |
| `korvaStore.ts` | Lưu model: IndexedDB theo từng mảnh (cùng loại kho app đã dùng cho file sách) |
| `korvaDownload.ts` | Tải theo từng mảnh Range, tiếp tục được khi dừng, kiểm tra kích thước và SHA-256 từng tệp |
| `korvaEngine.ts` | `korvaEngine`: `getStatus/download/remove/load/synthesizeWav/cancel/dispose` |
| `korvaWorker.ts` | Chạy mô hình trên ONNX Runtime Web (WASM) trong Web Worker |
| `korvaNative.ts` + `plugins/korva-ort/` | Cầu nối ONNX Runtime bản gốc cho iPhone (Swift) |
| `src/components/KorvaVoicePanel.tsx` | Tab "Offline (Korva)" dùng chung cho `VoiceDrawer` và `VoiceModal` |

Hai nơi chạy mô hình (cùng một mã `korvaPipeline.ts`):
1. **Web (mọi nơi):** Web Worker + ONNX Runtime Web. Không có cô lập chéo nguồn trong WebView của iOS nên chỉ một luồng; **đo trên máy tính: khoảng 0,6 lần thời gian thực ở 5 bước** (Chromium và WebKit cho cùng kết quả). Đủ để thử, chưa đủ để nghe liên tục ở tốc độ cao.
2. **Native (app iOS có plugin `korva-ort`):** ONNX Runtime bản Swift, nhiều luồng, mô hình nằm trong tệp native (ánh xạ bộ nhớ), tải thẳng vào tệp bằng URLSession (không qua JavaScript, không base64). Mỗi `session.run` đi qua cầu nối Capacitor dưới dạng tensor base64 (vài trăm KB mỗi bước). **Chưa biên dịch và chưa thử trên iPhone.**

`korvaEngine` tự chọn native nếu plugin có mặt, ngược lại dùng Web Worker. App iOS cũ (không có plugin) vẫn dùng được bằng đường web.

## Giao diện và trình phát
- Engine `korva` (URI giọng `korva:<tên>`), cài đặt `korvaVoice` (mặc định `khanh_vy`) và `korvaSteps` (mặc định **8**, giới hạn 3–32; ít bước = nhanh hơn, giọng kém hơn).
- Tab "Offline (Korva)" luôn hiện (không phụ thuộc server): trạng thái model, tải về có phần trăm/MB và nút Hủy, nút Xóa có xác nhận, 10 giọng với nút nghe thử (hiện thời gian tạo và hệ số thời gian thực), thanh trượt Tốc độ ↔ Chất lượng.
- `useTTS.ts`: tổng hợp từng câu thành WAV rồi phát qua `<audio>` hiện có (giữ nghe nền); đọc trước 5 câu, `LookaheadQueue` concurrency 1; mỗi câu có giới hạn 180 giây; lỗi (chưa tải, quá tải, worker chết) thì dừng ở trạng thái tạm dừng kèm thông báo tiếng Việt, không bỏ qua câu; worker chết thì engine tự quên và nạp lại.

## Số liệu đã đo (máy tính Ryzen 7 8845H; chưa có số trên iPhone)
Python gốc, 4 luồng, đoạn văn khoảng 21 giây:

| Số bước | 32 (mặc định gói) | 16 | 8 | 5 | 3 |
|---|---|---|---|---|---|
| Lần thời gian thực | 0,8 | 1,6 | 2,9–3,1 | 4,4–4,5 | 6,4–6,8 |

Ở 8 bước: 1 luồng 1,3x, 2 luồng 2,0x, 4 luồng khoảng 3,0x. ONNX Runtime Web một luồng: 0,98x ở 3 bước (Node), 0,6x ở 5 bước (Chromium) và 0,62x (WebKit).

## Kiểm chứng đã làm
- Chuẩn hóa văn bản, cắt câu, mã ký tự và xử lý đuôi âm thanh **khớp hoàn toàn với bản Python gốc** (`scripts/test-korva.mjs` với dữ liệu mẫu tạo từ gói `korvatts` 0.1.3 trong `scripts/fixtures/`).
- Thời lượng dự đoán của model qua ONNX Runtime Web khớp Python (lệch 4×10⁻⁶ giây) (`scripts/korva-smoke.mjs`).
- Tải model trọn vẹn (kiểm tra SHA-256) rồi tạo âm thanh trong Chromium và WebKit (Playwright); trong trình duyệt giả lập iPhone: mở tab, tải, nghe thử, đọc một chương mẫu 4 câu liên tiếp, đường lỗi khi model bị xóa.
- `tsc`, `oxlint`, `test-tts-recovery`, `test-korva` (17 đạt) và `qa-mobile-recovery` (đạt toàn bộ).

## Cập nhật 04/12/2026: plugin native tạm tắt
Lần biên dịch thử `ios-check-1` thất bại vì gói `microsoft/onnxruntime-swift-package-manager` (và `microsoft/onnxruntime`) trả 404 trên GitHub. Không dùng fork của người lạ. Plugin `plugins/korva-ort/` vẫn nằm trong repo nhưng **không còn là dependency** (`package.json`) nên không vào bản build; app chạy Korva bằng đường Web Worker. Bật lại bằng cách thêm `"korva-ort": "file:plugins/korva-ort"` khi có nguồn ONNX Runtime iOS đáng tin. Hệ quả: v0.3.0 không cần cài lại IPA, cập nhật qua nút trong app.

## Chưa kiểm chứng
- **Toàn bộ trên iPhone thật:** tốc độ, RAM, khóa màn hình, tải 382 MB, mở khóa âm thanh khi nghe thử.
- **Mã Swift của plugin chưa được biên dịch** (cần máy macOS; kiểm tra bằng thẻ `ios-check-*`) và API ONNX Runtime Swift dùng theo tài liệu, chưa chạy.
- Chất lượng giọng ở số bước thấp theo cảm nhận của bạn; chất lượng đọc số, tên riêng, từ nước ngoài (model đọc theo ký tự, không có bộ phiên âm).
- Core ML (phần cứng Apple) chưa dùng (`coreml` mới là tùy chọn dự phòng, chưa nối).

## Rủi ro
- Giấy phép dữ liệu huấn luyện (PhoAudiobook) chưa xác minh; trọng số Apache-2.0.
- Model mới, chưa có đánh giá độc lập.
- Nghe ở tốc độ 2.0 cần tổng hợp nhanh hơn 2 lần thời gian thực: có thể phải hạ số bước.
- Hugging Face chỉ cho `https://huggingface.co` gọi chéo nguồn, nên trong app iOS phải tải bằng HTTP gốc (plugin hoặc `CapacitorHttp`).
- Dung lượng bản web tăng khoảng 4 MB (tệp wasm của ONNX Runtime, nén).

## Phát hành
- Cần **IPA mới một lần** để có plugin native (kèm tăng `nativeRevision` nếu muốn chặn bản web cũ); bản web riêng vẫn cập nhật được bằng nút nhưng chỉ chạy đường web (chậm).
- Kiểm tra biên dịch native mà không phát hành: gắn thẻ `ios-check-<số>` (workflow IPA chỉ build, không đăng Release).

## Cách tự kiểm tra
```
KORVA_ASSETS_DIR=<thư mục có onnx/ và voice_styles/> node --test scripts/test-korva.mjs
KORVA_ASSETS_DIR=... node scripts/korva-smoke.mjs 5 khanh_vy out.wav     # tạo âm thanh bằng ONNX Runtime Web
KORVA_ASSETS_DIR=... npx vite --port 5180                                  # máy chủ thử phục vụ model ở /__korva/
```
Trong trình duyệt: đặt `localStorage["audioepub-korva-base"] = "http://127.0.0.1:5180/__korva/"` để tải model từ máy chủ thử thay vì Hugging Face.
