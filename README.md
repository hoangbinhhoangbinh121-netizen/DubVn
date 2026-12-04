# DubVN v3 — Dịch video + Clone giọng local + Text editor

## Cài đặt (Termux / Ubuntu)
```bash
pkg install nodejs ffmpeg python -y          # Termux
# hoặc: apt install nodejs ffmpeg python3 -y  # Ubuntu

pip install edge-tts faster-whisper          # STT + TTS cơ bản
pip install TTS                              # XTTS v2 (clone giọng local, ~2GB)
pip install demucs                           # Tách vocal từ nhạc (tùy chọn)

npm install
node server.js  # → http://localhost:3000
```

## Clone giọng LOCAL (không cần API key)
1. Vào tab Cài đặt → TTS Engine → chọn **XTTS v2 local**
2. Upload file giọng mẫu (1–10 phút WAV/MP3) hoặc tách vocal từ nhạc trước
3. Dịch video → server tự dùng XTTS v2 để đọc bằng giọng đó

Thứ tự fallback khi engine = "auto":
`ElevenLabs (nếu có key) → XTTS v2 → edge-tts → espeak`

## Text editor (tab ✏️ Chữ)
- Thêm chữ lên video sau khi dịch xong
- **23 font**: Anton, Bangers, Bebas Neue, Orbitron, Press Start 2P, Pacifico...
- Chỉnh: cỡ chữ, màu, opacity, viền (stroke), shadow (mờ/đậm/glow), blur nền, màu nền
- Căn trái/giữa/phải, kéo thả định vị
- Thời gian hiển thị (startSec → endSec)
- Burn vào video bằng ffmpeg drawtext → tải về

## Lệnh Admin
```
/test <loại>              — test effect trên chính mình
/prank <loại> <tên|all>   — hù người dùng
/pixels <size> <tên|all>  — pixelate màn hình
/pixel-all <effect>       — gửi effect tới tất cả
/auto on [min] [loại]     — bật auto trêu
/auto off
/coins <tên> <±số> [lý do]
/ban <tên> · /unban <tên>
```

## 12 loại hiệu ứng
Full-screen: `virus` `ransom` `bsod` `hacker` `lock` `ghost`
Canvas overlay: `pixels` `crt` `glitch` `rainbow` `matrix2` `deepfry`

## Deploy Render
```
Docker · Singapore · Starter $7 · Disk 1GB → /data
env: DATA_DIR=/data
```
