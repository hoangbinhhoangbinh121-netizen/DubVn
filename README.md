# DubVN – cài trong Termux
pkg install nodejs ffmpeg python -y
pip install edge-tts
npm install && node server.js   # mở http://localhost:3000
- Tài khoản đăng ký ĐẦU TIÊN = admin.
- Vào tab Cài đặt: dán API key (OpenAI hoặc Groq). Thêm ElevenLabs key để dùng giọng clone từ voices/default.mp3.
- Không có ElevenLabs key → dùng edge-tts (vi-VN-HoaiMyNeural) + cao độ 1.3x.
- Lệnh admin: /virus <tên|all>, /ban, /unban
