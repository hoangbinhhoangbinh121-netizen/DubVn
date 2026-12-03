# DubVN – cài trong Termux
pkg install nodejs ffmpeg python -y
pip install edge-tts
npm install && node server.js   # mở http://localhost:3000
- Tài khoản đăng ký ĐẦU TIÊN = admin.
- Vào tab Cài đặt: dán API key (OpenAI hoặc Groq). Thêm ElevenLabs key để dùng giọng clone từ voices/default.mp3.
- Không có ElevenLabs key → dùng edge-tts (vi-VN-HoaiMyNeural) + cao độ 1.3x.
- Lệnh admin: /virus <tên|all>, /ban, /unban

# Deploy Render
New → Web Service → repo này → Runtime: Docker. Thêm env DATA_DIR=/data và gắn Disk mount /data (gói trả phí) để không mất tài khoản khi restart.

# Render nên chọn
Docker · Region Singapore · Instance Starter ($7) trở lên (video dài: Standard 2GB RAM) · Disk 1GB mount /data · env DATA_DIR=/data · Health check path: /
Clone giọng: mỗi người nhập ElevenLabs Key riêng rồi upload mẫu ở tab Cài đặt.

# Chế độ miễn phí
Không nhập key: STT faster-whisper (stt.py, cần pip install faster-whisper) + Google Dịch + edge-tts. Gemini: nhập Gemini Key ở Cài đặt.
