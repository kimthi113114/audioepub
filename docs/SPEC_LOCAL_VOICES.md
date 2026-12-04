# SPEC: Giọng đọc chạy hoàn toàn trên iPhone (không cần server)

> Trạng thái: **đã chọn KorvaTTS (04/12/2026, sau khi nghe thử); đã viết động cơ và giao diện, chưa thử trên iPhone**. Xem mục 11 và [SPEC_KORVA_ONDEVICE.md](SPEC_KORVA_ONDEVICE.md). Mọi con số ghi rõ nguồn: *đo trên máy này*, *nguồn web* (có liên kết ở cuối), hoặc *chưa biết / cần đo trên iPhone thật*.

## 1. Mục tiêu
Nghe truyện bằng giọng tiếng Việt **tốt hơn giọng hệ thống iOS**, **không cần máy chủ**, **không cần mạng** (sau khi đã tải model một lần), dùng được khi **khóa màn hình**, và **không làm iOS tắt app** vì tốn bộ nhớ.

Tiêu chí lựa chọn: chất lượng giọng, tốc độ tổng hợp so với thời gian thực, RAM đỉnh, dung lượng tải, độ khó tích hợp, giấy phép.

Điểm đặc biệt của app này: bạn thường nghe ở **tốc độ 2.0**. App tăng tốc bằng `audio.playbackRate`, còn model luôn tổng hợp ở tốc độ thường, nên **model phải tổng hợp nhanh hơn 2 lần thời gian thực** mới theo kịp (bài học từ VieNeu Turbo ở bản v0.1.6).

## 2. Hiện trạng trong app
| Engine | Chạy ở đâu | Tình trạng |
|---|---|---|
| Hệ thống (`system`, Web Speech) | trên máy | Dùng được, chỉ có các giọng iOS cài sẵn (thường 1 giọng Việt). Ở nền không đáng tin (đã ghi trong spec iOS). |
| Piper (`neural`) | trên máy, ONNX Runtime Web (wasm) | Mã còn trong `piperService.ts`, `piperVoices.ts`, nhánh `neural` của `useTTS.ts`. **Hiện không có tab trong giao diện** và **không chạy được trong IPA**: bản static không đóng gói thư mục `/onnx/` (wasm), mà `patch-piper` trỏ về `/onnx/`. Model là `vi_VN-vivos-x_low` (27,8 MB, 65 giọng, chất lượng thấp nhất của Piper). |
| Edge, VieNeu (Turbo/Nano) | máy chủ | Cần server. |

## 3. Ràng buộc của iPhone (nghiên cứu)
- **Bộ nhớ của WebView:** một thảo luận trên diễn đàn Apple ghi giới hạn khoảng **2048 MB** cho tiến trình WebContent trên iPhone (nguồn web, chưa kiểm chứng trên máy bạn). Model nặng hàng GB (VieNeu Turbo 3,8 GB) **không khả thi**.
- **ONNX Runtime Web trên iOS 26:** có báo cáo lỗi WebKit về rò rỉ bộ nhớ "Page" làm app bị tắt, liên quan issue ONNX Runtime 26827; nhiều model chạy được trên iOS 18 nhưng hỏng trên iOS 26. **Chưa xác minh đã sửa chưa** — cần kiểm tra khi thử.
- **WebGPU:** có từ iOS 26 nhưng báo cáo ghi chưa ổn định, giới hạn kích thước buffer chặt hơn macOS, tiến trình GPU bị hệ thống tắt vì hết bộ nhớ. Coi là tính năng tăng cường, không phải nền tảng.
- **Nền / khóa màn hình:** đường phát hiện tại (`<audio>` + vòng im lặng + `AudioSessionKeeper`) đã được thiết kế cho việc này; engine mới nên **tạo ra file âm thanh (WAV/Blob) rồi phát bằng chính đường đó** để hưởng cùng cơ chế.
- **Lưu model:** OPFS có sẵn trong mã Piper; **chưa kiểm chứng** OPFS có bền trong origin `capacitor://localhost` không. Phương án dự phòng: plugin Filesystem của Capacitor.

## 4. Các ứng viên
### A. Giọng hệ thống iOS (nâng cấp trải nghiệm, không thêm engine)
- iOS cho tải giọng **Enhanced/Premium** ở Cài đặt → Trợ năng → Nội dung được đọc → Giọng nói (iOS 17–18); trên **iOS 26** mục này đổi tên thành *Đọc & Nói* (nguồn web). Giọng tải xong dùng chung toàn hệ thống nên Web Speech của app thấy được sau khi khởi động lại app.
- **Chưa biết:** giọng Việt ("Linh") có bản Enhanced/Premium hay không. Cần xem danh sách giọng trên iPhone của bạn.
- Cải tiến kỹ thuật: `AVSpeechSynthesizer.write(_:toBufferCallback:)` (iOS 13+) cho phép lấy PCM thay vì phát trực tiếp, để đưa qua đường phát nền của app. Chưa thử trong dự án (cần plugin native).
- Dung lượng 0 MB (hoặc vài chục MB cho bản Enhanced), giấy phép của Apple, rủi ro thấp nhất.

### B. Piper (VITS) tiếng Việt
- Có 3 giọng trong kho `rhasspy/piper-voices`: `vivos` (x_low, 65 người nói, 16 kHz, app đang dùng), `vais1000` (medium), `25hours_single` (low). Hai giọng sau khoảng **63 MB** mỗi giọng (nguồn web: 63,1 MB cho 25hours_single-low; vais1000-medium khoảng 63 MB trên bản sherpa-onnx).
- Hướng đề xuất: **`vais1000-medium`** (một người nói, chất lượng "medium", cao hơn `vivos x_low`). **Chưa nghe thử** nên chưa khẳng định hay hơn hẳn; cần nghe A/B với giọng Edge Hoài My.
- VITS nhỏ nên thường chạy nhanh (nhiều lần thời gian thực trên máy tính); **chưa có số trên iPhone**.
- Chạy được bằng ONNX Runtime Web (mã đã có) hoặc sherpa-onnx native (xem mục E).
- Giấy phép: cần đọc thẻ model từng giọng (dữ liệu VIVOS có thể chỉ cho phi thương mại; **chưa xác minh**).

### C. VieNeu Nano (cùng họ với VieNeu hiện đang dùng ở server)
- Nguồn web: ~48M tham số, flow-matching, ONNX, không cần PyTorch, 24 kHz, 11 giọng có sẵn và hỗ trợ nhân bản giọng; README ghi RTF 0,11–0,22 trên CPU máy tính, chất lượng "Good, gần Turbo với văn bản thường", yếu hơn ở tiếng Anh. Giấy phép: danh mục bên thứ ba ghi apache-2.0, **chưa xác minh trên thẻ model gốc**.
- **Đo trên máy này (đã có):** 4 tệp ONNX, tổng **268,7 MB** (`vector_estimator` 147,9 MB; `codec_decoder` 94,7 MB; `text_encoder` 25,3 MB; `duration_predictor` 0,7 MB). Trên máy tính (4 luồng, Python) đạt **khoảng 2,06 lần thời gian thực** (RTF khoảng 0,49), thấp hơn số trong README (có thể do số bước khử nhiễu mặc định khác). **Không có số trên iPhone.**
- Mã suy luận gốc `v3nano.py` dài 510 dòng, dùng `numpy`, cùng bộ chuẩn hóa/phiên âm tiếng Việt `vieneu_utils.phonemize_text`. Đưa lên điện thoại nghĩa là **viết lại phần tiền xử lý và vòng lặp khử nhiễu** bằng TypeScript hoặc Swift. Đây là phần việc lớn nhất.
- Hai đường chạy:
  1. **Web (ONNX Runtime Web)**: có thể giao qua nút cập nhật (không cần IPA mới), nhưng dính rủi ro bộ nhớ và lỗi iOS 26 ở mục 3.
  2. **Native (onnxruntime-objc/Swift, có thể bật CoreML)**: ổn định bộ nhớ, tận dụng được phần cứng Apple, nhưng cần plugin Capacitor tự viết, **IPA mới** và tăng `nativeRevision`.
- Ở tốc độ nghe 2.0, RTF cần ≥ 2,0 mới theo kịp; Nano trên máy tính chỉ vừa chạm ngưỡng nên **trên điện thoại có nguy cơ không đủ**. Giải pháp bù: đọc trước nhiều câu, cache lại câu đã tổng hợp, tổng hợp trước cả chương khi sạc/đứng yên.

### D. VieNeu Turbo
**Không khả thi trên iPhone**: 3,8 GB model, vượt giới hạn bộ nhớ và dung lượng tải hợp lý.

### E. sherpa-onnx (khung chạy native chung)
- Dự án k2-fsa có API Swift và iOS, hỗ trợ các model VITS/Piper và có sẵn bản chuyển đổi cho `vits-piper-vi_VN-vivos-x_low` và `vais1000-medium` (nguồn web). Có gói React Native/Flutter; **chưa thấy plugin Capacitor** nên phải tự viết cầu nối.
- Dùng được cho Piper (giọng B). Cần `espeak-ng-data` đi kèm (phiên âm).
- Là lựa chọn native nếu ONNX Runtime Web gặp vấn đề bộ nhớ trên iOS 26.

### F. Không khuyến nghị
- **MMS-TTS tiếng Việt** (`facebook/mms-tts-vie`): giấy phép **CC-BY-NC 4.0** (chỉ phi thương mại, đã xác nhận), VITS chất lượng vừa; chỉ cân nhắc nếu Piper không đạt.
- **Kokoro-Vietnamese**: đã gỡ khỏi app theo yêu cầu; chỉ chạy qua gói Python có bộ phiên âm riêng nên chuyển lên điện thoại khó; `kokoro-js` không hỗ trợ tiếng Việt chính thức, và không có số liệu cho iPhone Safari.

### G. Khảo sát bổ sung: các model đã train sẵn cho tiếng Việt (04/12/2026)
Tìm bằng một tiến trình nghiên cứu riêng (chỉ đọc thẻ model/README, **không nghe âm thanh, không đo gì**). Nhận xét về chất lượng đều là của tác giả hoặc cộng đồng; **chưa có bảng so sánh khách quan nào** giữa các model Việt trên cùng bộ test.

| Model | Chi tiết | Chất lượng (bằng chứng) | Chạy trên iPhone | Giấy phép |
|---|---|---|---|---|
| **KorvaTTS** (`dogenthq/KorvaTTS`) | 99M tham số, kiến trúc Supertonic 3 **huấn luyện lại từ đầu cho tiếng Việt**; 44,1 kHz; 10 giọng (5 nữ, 5 nam), không nhân bản giọng; `vector_estimator` fp32 256 MB | Chỉ có mẫu demo, **chưa có MOS/WER/đánh giá nghe**; một thảo luận trên Hugging Face | Thẻ model ghi thư mục `onnx/` và `voice_styles/` chép vào bất kỳ runtime Supertonic 3 nào đều chạy; **chưa thấy ai thử trên iPhone** | Apache-2.0 (trọng số, giọng, mã); dữ liệu PhoAudiobook đã lọc, giấy phép dữ liệu **chưa xác minh** |
| **Supertonic 3** (`Supertone/supertonic-3`) | 99M, 31 ngôn ngữ **có tiếng Việt**, phát hành 29/04/2026; 10 giọng | Tác giả tự công bố WER tiếng Việt 4,49 và **nhận tiếng Việt là ngôn ngữ yếu hơn** | **Có đường chạy rõ nhất:** bản Core ML của FluidInference (khoảng 189 MB fp16 / 129 MB int8, iOS 17+ nhưng bản fp16 ghi iOS 18+), repo chính thức có thư mục `ios/`. Trên Mac M2 khoảng 8,5 lần thời gian thực; **chưa có số trên iPhone**. Repo gốc có thông báo sẽ lưu trữ (chỉ một nguồn) | Trọng số OpenRAIL-M (có điều khoản hạn chế sử dụng, dùng cá nhân được), mã MIT |
| **Kokoro-Vietnamese-Lite** (`loanhviet`) | ~8M tham số, **9,2 MB** int8, 24 kHz, 2 giọng | Tác giả tự đo UTMOS 2,32 (nữ) và 2,92 (nam), thấp hơn bản gốc; tự nhận lỗi ngắt nghỉ, đọc số | onnxruntime-web (WASM) chạy trong WebView; RTF 0,075 một luồng trên i5 (tự đo) | Apache-2.0. **Chỉ một nguồn; tìm kiếm độc lập của mình không thấy trang này** |
| VieNeu Nano / Turbo | xem mục C và D | Tác giả tự chấm Nano 3 sao ("kém Turbo, nhịp phẳng hơn"), Turbo 5 sao | | Apache-2.0 |
| **Loại:** MaiLinh-TTS-CoreML, VietTTS, F5-TTS Việt, MMS, viXTTS | | | | MaiLinh cấm thương mại và không rõ giấy phép; VietTTS và MMS là CC-BY-NC; F5-TTS Việt được báo phi thương mại (chưa mở thẻ để xác nhận); viXTTS nặng, chưa kiểm giấy phép CPML |

**Nhận xét quan trọng (suy luận của mình, chưa kiểm chứng):** VieNeu Nano có cấu trúc 4 tệp ONNX (`text_encoder`, `duration_predictor`, `vector_estimator`, `codec_decoder`) rất giống họ Supertonic/KorvaTTS (bộ mã hóa văn bản, dự đoán độ dài, ước lượng vector khử nhiễu, bộ giải mã). Nếu đúng, **một lớp chạy trên iPhone có thể phục vụ cả ba model**; nên kiểm tra điều này trước khi port riêng cho Nano. Cũng có các kho khác chưa xem: `nghiakvnvsd/korva-tts-v1` (gói ONNX), `OpenVoiceOS/phoonnx-supertonic`, `tsdocode/trada-tts` (10M).

**Cách nghe thử (rẻ nhất, bạn tự nghe):** trang `offlinetts.com/tts/vietnamese` (Supertonic 3 chạy trong trình duyệt, 10 giọng; chưa kiểm tra trang còn hoạt động), các Space trên Hugging Face của Supertonic 3 và KorvaTTS (thảo luận #1 của KorvaTTS xin Space demo, nên có thể chưa có).

## 5. Bảng so sánh
| Phương án | Dung lượng tải | Chất lượng | Tốc độ trên iPhone | Cần IPA mới | Độ khó | Ghi chú |
|---|---|---|---|---|---|---|
| A. Giọng hệ thống (+Enhanced) | 0 – vài chục MB | Trung bình (chưa biết có bản cao) | Tức thì | Không | Thấp | Rủi ro thấp nhất |
| B. Piper `vais1000-medium` | ~63 MB + wasm | Khá (chưa nghe thử) | Chưa đo (nhiều khả năng nhanh) | Không | Thấp–vừa | Mã sẵn, sửa đóng gói |
| C1. VieNeu Nano (web) | ~269 MB | Tốt hơn B (theo mô tả) | Chưa đo, có nguy cơ < 2x | Không | Cao | Rủi ro bộ nhớ iOS 26 |
| C2. VieNeu Nano (native) | ~269 MB | như C1 | Chưa đo, có thể nhanh hơn C1 | **Có** | Rất cao | Plugin Swift + port |
| G1. KorvaTTS (họ Supertonic, huấn luyện cho tiếng Việt) | khoảng 300+ MB (chưa rõ đủ bộ) | Chưa có đánh giá; cần nghe thử | Chưa đo | Có (nếu native) hoặc không (nếu ONNX web) | Vừa–cao | Ứng viên "giọng hay" đáng thử đầu tiên |
| G2. Supertonic 3 qua Core ML (FluidAudio) | 129–189 MB | Tiếng Việt yếu hơn theo chính tác giả | ~8,5x trên M2, chưa đo iPhone | **Có** (Core ML, native) | Vừa | Đường chạy iOS rõ nhất |
| G3. Kokoro-Vietnamese-Lite | 9,2 MB | UTMOS thấp (tự đo) | Rất nhanh (tự đo, PC) | Không (WASM) | Thấp | Phương án nhỏ, nhanh, chưa chắc hay |
| D. VieNeu Turbo | 3,8 GB | Cao nhất | — | — | — | Không khả thi |

## 6. Đề xuất theo giai đoạn
**Bước 0.5 — nghe thử trước khi quyết định (chưa viết mã app).** Vì ưu tiên của bạn là *giọng hay*, nên nghe A/B cùng một đoạn văn: Edge Hoài My, VieNeu Nano, Piper `vais1000-medium`, Supertonic 3 và KorvaTTS. Có thể tạo sẵn các file âm thanh mẫu trên máy tính (gói Python `korvatts` và các model đều có sẵn) để bạn nghe ngay. Kết quả này quyết định có đáng port hay không.

**Giai đoạn 0 — giọng hệ thống tốt hơn (web, giao bằng nút cập nhật).** Trong tab "Trên máy": hiển thị số giọng Việt tìm thấy, mức chất lượng nếu đọc được, và hướng dẫn tải giọng Enhanced/Premium theo đúng phiên bản iOS (17–18 hoặc 26). Đo xem iPhone của bạn có giọng Việt nào.

**Giai đoạn 1 — Piper `vais1000-medium` offline (web).**
1. Đóng gói chỉ **các tệp wasm cần thiết** của ONNX Runtime Web vào bản web (không phải cả thư mục 136 MB trong `public/onnx`).
2. Thêm lại tab "Giọng offline" với trạng thái tải model, dung lượng, nút xóa; lưu model bằng OPFS (kiểm chứng trong `capacitor://localhost`) hoặc Filesystem.
3. Thêm giọng `vais1000-medium`; giữ `vivos` cho người cần nhiều giọng.
4. **Spike trên iPhone thật** (cách rẻ nhất: một trang đo ẩn giao qua nút cập nhật): RTF, RAM đỉnh, có bị tắt app không trên iOS hiện tại, nghe A/B với Edge.

**Giai đoạn 2 — nhóm model họ Supertonic: KorvaTTS / Supertonic 3 / VieNeu Nano (chỉ làm nếu giai đoạn 1 không đủ tốt, và sau khi nghe thử).** Lớp chạy chung có thể phục vụ cả ba model (xem nhận xét ở mục G).
1. Spike web: nạp 4 tệp ONNX bằng ONNX Runtime Web, đo RAM và RTF một câu trên iPhone (không cần viết lại trọn pipeline để biết thông lượng thô). Cổng quyết định: RAM đỉnh < ~1 GB và RTF ≥ 1,5.
2. Nếu đạt: port `v3nano.py` + chuẩn hóa văn bản sang TypeScript.
3. Nếu web không đạt (bộ nhớ/lỗi iOS 26): chuyển sang native (plugin Swift dùng onnxruntime-objc), phát hành IPA mới.

**Không làm:** Turbo, Kokoro, MMS (trừ khi các phương án trên thất bại).

## 7. Kiến trúc chung đề xuất
- Giao diện engine cục bộ: `ensureModel(onProgress)`, `voices()`, `synthesize(text, voice) → Blob (WAV)`, `dispose()` trong `src/services/local/`.
- Dùng lại `LookaheadQueue`: đọc trước 5 câu, **concurrency 1** cho engine CPU (không có worker song song như server).
- **Cache âm thanh trên máy** theo (engine, giọng, văn bản) với giới hạn dung lượng; hiển thị trong màn "Bộ nhớ & cache" (`StorageModal`).
- Chạy tổng hợp trong **Web Worker** để không chặn giao diện; giải phóng model khi rời đọc truyện lâu.
- Phát qua đường `<audio>` hiện có để giữ nghe nền.
- Báo lỗi rõ khi hết bộ nhớ: dừng, đề xuất giọng nhẹ hơn, không treo.

## 8. Tiêu chí chấp nhận (cho từng giai đoạn triển khai)
1. Nghe được một chương liên tục ở tốc độ 1.0 không ngắt quãng; ở tốc độ 2.0 chấp nhận được hoặc có thông báo rõ khi không theo kịp.
2. RAM đỉnh trong WebView < 1 GB (hoặc dưới ngưỡng bị tắt đo được); không bị iOS tắt app khi đọc 30 phút.
3. Khóa màn hình nghe 10 phút không dừng; chuyển câu và chuyển chương ở nền vẫn tiếp tục.
4. Tải model có thanh tiến độ, hủy/tiếp tục, báo dung lượng; xóa model giải phóng bộ nhớ.
5. Nghe thử A/B với Edge Hoài My: giọng mới được bạn chấp nhận về độ tự nhiên.
6. Hoạt động ở chế độ máy bay sau khi đã tải model.

## 9. Rủi ro và điều chưa biết
- **Không có số liệu trên iPhone** cho bất kỳ model nào ở đây (RTF, RAM). Mọi dự đoán về tốc độ trên điện thoại là suy luận.
- Lỗi rò rỉ bộ nhớ của ONNX Runtime Web trên iOS 26 có thể chặn đường web.
- OPFS có thể không bền trong `capacitor://localhost`.
- Giấy phép Nano và dữ liệu VIVOS chưa xác minh trên thẻ model gốc.
- Giọng Việt Enhanced/Premium của iOS có tồn tại hay không chưa biết.
- Phần native (nếu cần) kéo theo IPA mới và ký lại mỗi 7 ngày với bản miễn phí.
- Chất lượng Piper `vais1000-medium` chưa được nghe thử.

## 10. Câu hỏi cần bạn trả lời trước khi triển khai
0. **(Mới)** Với KorvaTTS: mức số bước thấp nhất bạn thấy vẫn hay là bao nhiêu (32/16/8/5/3), và bạn thích những giọng nào?
1. iPhone của bạn đời nào và chạy iOS bao nhiêu? (quyết định nhiều rủi ro ở mục 3)
2. Bạn ưu tiên **chất lượng giọng** hay **dung lượng/độ đơn giản**? Chấp nhận tải khoảng 269 MB cho Nano không?
3. Bạn có thường nghe ở tốc độ 2.0 khi không có mạng không? (nếu có, Nano có nguy cơ không theo kịp)
4. Có muốn mình **tạo file nghe thử A/B** (Edge, VieNeu Nano, Piper, Supertonic 3, KorvaTTS) trên máy tính để bạn nghe trước không?
5. Có muốn mình bắt đầu bằng **Giai đoạn 0 + 1** (rủi ro thấp, giao qua nút cập nhật, chưa cần IPA mới) không?

## 11. Quyết định: KorvaTTS làm giọng offline chính
Bạn đã nghe thử và chọn KorvaTTS (`dogenthq/KorvaTTS`, 99M tham số, 10 giọng, 44,1 kHz, Apache-2.0). Mục này ghi dữ liệu đã đo và kế hoạch.

### 11.1. Dữ liệu đã đo trên máy này (Ryzen 7 8845H, ONNX Runtime CPU, đoạn văn ~21 giây)
Tốc độ phụ thuộc chủ yếu vào **số bước khử nhiễu** (`total_steps`, mặc định của gói là **32**). Số bước ít hơn thì nhanh hơn gần tỉ lệ nghịch, nhưng chất lượng có thể giảm: **bạn cần nghe và chọn mức thấp nhất vẫn hay** (trang `tts-samples/index.html` mục "So sánh số bước").

| Số bước | 32 (mặc định) | 16 | 8 | 5 | 3 |
|---|---|---|---|---|---|
| Lần thời gian thực, 4 luồng | 0,8 | 1,6 | 2,9–3,1 | 4,4–4,5 | 6,4–6,8 |

Ở 8 bước, theo số luồng: **1 luồng 1,3x, 2 luồng 2,0x, 4 luồng khoảng 3,0x**. Điện thoại thường chỉ có 2 nhân hiệu năng cao, nên số 1–2 luồng là gần nhất. **Đây vẫn là số trên máy tính, chưa có số trên iPhone.** Nghe ở tốc độ 2.0 cần ≥ 2x.

### 11.2. Kích thước và độ phức tạp
- Model: 4 tệp ONNX, **khoảng 380 MB** (`vector_estimator` 245 MB, `vocoder` 97 MB, `text_encoder` 34 MB, `duration_predictor` 3 MB) + 10 tệp giọng JSON nhỏ. Có thể cân nhắc lượng tử hóa (fp16/int8) để giảm dung lượng và RAM; **chưa thử, chưa biết ảnh hưởng chất lượng**.
- Toàn bộ mã suy luận của gói Python chỉ **khoảng 650 dòng** (lõi khoảng 400 dòng): mã hóa văn bản theo bảng ký tự `unicode_indexer.json` → `duration_predictor` → `text_encoder` → vòng lặp Euler `total_steps` lần chạy `vector_estimator` (đầu vào: `noisy_latent`, `text_emb`, `style_ttl`, `text_mask`, `latent_mask`, `current_step`, `total_step`) → `vocoder`. Rất dễ chuyển sang TypeScript hoặc Swift. Không cần bộ phiên âm (espeak) vì mã hóa theo ký tự.

### 11.3. Kế hoạch
1. **Chọn cấu hình:** bạn nghe các mức bước (32/16/8/5/3), chọn mức thấp nhất vẫn hay và 2–4 giọng ưa thích.
2. **Spike trên iPhone thật (đo trước khi viết nhiều):** trang đo ẩn dùng ONNX Runtime Web, giao qua nút cập nhật (không cần IPA mới): nạp 4 tệp ONNX, chạy 1 câu ở mức bước đã chọn, báo RTF và RAM đỉnh. Cổng quyết định: RAM đỉnh < ~1 GB và RTF ≥ 2 ở mức bước chọn (cần ≥ 2 để nghe tốc độ 2.0). Lưu ý ONNX Runtime Web (WASM) thường chậm hơn bản native khoảng 1,5–3 lần (ước lượng, chưa đo) và có rủi ro bộ nhớ trên iOS 26 (mục 3).
3. **Nếu spike web không đạt** (RAM hoặc tốc độ): làm bản **native** (plugin Capacitor viết bằng Swift, ONNX Runtime iOS, có thể bật Core ML), cần IPA mới và tăng `nativeRevision`. Lõi chỉ khoảng 400 dòng nên công sức vừa phải.
4. **Port pipeline** sang TypeScript (chạy trong Web Worker) hoặc Swift, kèm kiểm thử so khớp với gói Python (cùng văn bản, cùng seed phải ra âm thanh gần giống).
5. **Tích hợp vào app:** engine mới `local-korva` (`src/services/local/`), tải model có tiến độ và lưu bền (OPFS hoặc Filesystem), tab "Giọng offline" với 10 giọng và mục chỉnh "chất lượng/tốc độ" (số bước), đọc trước 5 câu với concurrency 1, cache âm thanh trên máy, phát qua `<audio>` để giữ nghe nền, quản lý trong "Bộ nhớ & cache".
6. **Dự phòng:** nếu chạy chậm, vẫn có thể bật chế độ "tổng hợp trước cả chương" khi máy đang sạc hoặc đứng yên.

### 11.4. Rủi ro riêng của Korva
- Model mới, **chưa có đánh giá độc lập** (MOS/WER) ngoài mẫu demo và nghe thử của bạn; chưa ai báo chạy trên iPhone.
- Giấy phép dữ liệu huấn luyện (PhoAudiobook) chưa xác minh; trọng số Apache-2.0. Thẻ model yêu cầu chỉ nhân bản giọng có quyền (không áp dụng ở đây vì dùng giọng sẵn có).
- Tốc độ 2.0 cần mức bước thấp; nếu giọng ở mức bước thấp không đủ hay, sẽ phải chọn giữa chất lượng và theo kịp tốc độ nghe.
- Không có phiên âm nên đọc số, từ viết tắt, tiếng Anh phụ thuộc vào cách model xử lý ký tự: cần nghe thử câu có số, tên riêng, từ nước ngoài, dấu câu lạ.
- Thư viện Python của Korva dùng 4 luồng mặc định trong lúc đo; thông số trên iPhone chưa biết.

## Nguồn
- Danh sách giọng Piper tiếng Việt (Hugging Face): [vi/vi_VN](https://huggingface.co/rhasspy/piper-voices/tree/main/vi/vi_VN/vais1000/medium), [25hours_single](https://huggingface.co/rhasspy/piper-voices/tree/952f41d04e72535c242ae181b2ee1ed13d357d12/vi/vi_VN/25hours_single)
- sherpa-onnx: [trang model vits-piper-vi_VN-vivos-x_low](https://k2-fsa.github.io/sherpa/onnx/tts/all/Vietnamese/vits-piper-vi_VN-vivos-x_low.html), [vais1000-medium](https://huggingface.co/csukuangfj/vits-piper-vi_VN-vais1000-medium/tree/main), [Swift API](https://csukuangfj.github.io/sherpa/onnx/swift-api/index.html)
- VieNeu: [VieNeu-TTS v3 Nano (Hugging Face)](https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Nano), [GitHub pnnbao97/VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS), [PyPI vieneu](https://pypi.org/project/vieneu/)
- ONNX Runtime trên iOS: [Objective-C](https://onnxruntime.ai/docs/get-started/with-obj-c.html), [CoreML EP](https://onnxruntime.ai/docs/execution-providers/CoreML-ExecutionProvider.html), [Swift Package Manager](https://github.com/microsoft/onnxruntime-swift-package-manager)
- Rủi ro WebKit/iOS 26: [WebKit bug 311598](https://bugs.webkit.org/show_bug.cgi?id=311598), [bug 303203](https://bugs.webkit.org/show_bug.cgi?id=303203), [bug 275958](https://bugs.webkit.org/show_bug.cgi?id=275958), [diễn đàn Apple về giới hạn bộ nhớ](https://developer.apple.com/forums/thread/823061), [WebGPU trên các trình duyệt](https://web.dev/blog/webgpu-supported-major-browsers)
- Kokoro trên trình duyệt/Core ML: [kokoro-js](https://npmjs.com/package/kokoro-js), [Kokoro Core ML](https://huggingface.co/mattmireles/kokoro-coreml)
- MMS-TTS tiếng Việt: [facebook/mms-tts-vie](https://huggingface.co/facebook/mms-tts-vie)
- Giọng Enhanced/Premium của iOS: [hướng dẫn Logos](https://support.logos.com/hc/en-us/articles/6024414864269-How-do-I-set-up-enhanced-voices-in-iOS)
- Khảo sát bổ sung: [KorvaTTS](https://huggingface.co/dogenthq/KorvaTTS), [gói korvatts (PyPI)](https://pypi.org/project/korvatts/), [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), [Core ML của FluidInference](https://huggingface.co/FluidInference/supertonic-3-coreml), [Kokoro-Vietnamese-Lite](https://huggingface.co/loanhviet/Kokoro-Vietnamese-Lite), [MaiLinh-TTS-CoreML](https://huggingface.co/beyoru/MaiLinh-TTS-CoreML), [VietTTS](https://huggingface.co/dangvansam/viet-tts), [PhoAudiobook (arXiv 2506.01322)](https://arxiv.org/abs/2506.01322), [offlinetts.com](https://offlinetts.com/tts/vietnamese/)
