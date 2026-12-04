FROM node:20-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip \
 && pip3 install --break-system-packages edge-tts faster-whisper && rm -rf /var/lib/apt/lists/*
RUN python3 -c "from faster_whisper import WhisperModel as W;W('tiny');W('base')"
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
CMD ["node","server.js"]
