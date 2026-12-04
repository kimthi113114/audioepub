"""Throughput check for the TTS backend. Run inside the container:
    docker exec audioepub-tts python /app/docker/bench.py
VieNeu Turbo must be generated at >= 2.0x real time to keep up with listening at speed 2.0."""
import json
import os
import random
import threading
import time
import urllib.error
import urllib.request

URL = os.environ.get("TTS_URL", "http://127.0.0.1:8080/api/tts")
WORKERS = int(os.environ.get("TTS_WORKERS", "2"))
RUN = random.randint(1, 10**6)


def call(body):
    t = time.time()
    try:
        r = urllib.request.urlopen(
            urllib.request.Request(URL, json.dumps(body).encode(), {"Content-Type": "application/json"}), timeout=300
        )
        data = r.read()
        return r.status, len(data), time.time() - t
    except urllib.error.HTTPError as e:
        return e.code, len(e.read()), time.time() - t


health = json.loads(urllib.request.urlopen(URL + "?health=1", timeout=10).read())
print("health:", health)
print("edge  : status %d, %d bytes, %.1fs" % call({"text": f"Thử Edge số {RUN}.", "voice": "vi-VN-HoaiMyNeural", "engine": "edge"}))

for mode, rate in (("v3turbo", 96000), ("v3nano", 48000)):
    results = [None] * 8
    gate = threading.Semaphore(WORKERS)

    def run(i):
        with gate:
            results[i] = call({
                "text": f"Câu số {i} mã {RUN}, một câu có độ dài vừa phải để đo tốc độ tổng hợp giọng nói tiếng Việt.",
                "voice": "vieneu:Trúc Ly", "engine": "vieneu", "mode": mode,
            })

    call({"text": f"Khởi động {mode} {RUN}.", "voice": "vieneu:Trúc Ly", "engine": "vieneu", "mode": mode})  # model load
    t0 = time.time()
    threads = [threading.Thread(target=run, args=(i,)) for i in range(8)]
    for t in threads:
        t.start()
        time.sleep(0.01)
    for t in threads:
        t.join()
    wall = time.time() - t0
    ok = [r for r in results if r and r[0] == 200]
    audio = sum((r[1] - 44) / rate for r in ok)
    factor = audio / wall if wall else 0
    verdict = "ĐỦ cho tốc độ 2.0" if factor >= 2.2 else ("sát ngưỡng 2.0" if factor >= 2.0 else "KHÔNG đủ cho tốc độ 2.0")
    print(f"{mode}: {len(ok)}/8 ok, {audio:.1f}s audio in {wall:.1f}s => {factor:.2f}x real time ({verdict})")
