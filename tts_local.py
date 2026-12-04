#!/usr/bin/env python3
"""
tts_local.py — XTTS v2 local TTS, no API key required
Usage: python3 tts_local.py <text> <output.wav> [speaker_wav] [lang]
Falls back to pyttsx3 → espeak if TTS not installed
"""
import sys, os, json

text     = sys.argv[1] if len(sys.argv)>1 else "Xin chào"
out_file = sys.argv[2] if len(sys.argv)>2 else "/tmp/out.wav"
speaker  = sys.argv[3] if len(sys.argv)>3 else None
lang     = sys.argv[4] if len(sys.argv)>4 else "vi"

# Map lang code → XTTS lang string
LANG_MAP = {"vi":"vi","en":"en","zh":"zh-cn","ja":"ja","ko":"ko","th":"th","fr":"fr","es":"es"}
xtts_lang = LANG_MAP.get(lang, "vi")

def try_xtts():
    from TTS.api import TTS
    model_name = "tts_models/multilingual/multi-dataset/xtts_v2"
    tts = TTS(model_name, progress_bar=False)
    kw = dict(text=text, file_path=out_file, language=xtts_lang, split_sentences=True)
    if speaker and os.path.exists(speaker):
        kw["speaker_wav"] = speaker
    tts.tts_to_file(**kw)
    return True

def try_pyttsx3():
    import pyttsx3
    engine = pyttsx3.init()
    engine.setProperty("rate", 160)
    engine.save_to_file(text, out_file)
    engine.runAndWait()
    return True

def try_espeak():
    import subprocess
    subprocess.run(["espeak-ng", "-v", lang, "-w", out_file, text], check=True)
    return True

def try_edge_tts():
    import asyncio, edge_tts
    VOICES = {"vi":"vi-VN-HoaiMyNeural","en":"en-US-JennyNeural","zh":"zh-CN-XiaoxiaoNeural",
              "ja":"ja-JP-NanamiNeural","ko":"ko-KR-SunHiNeural","fr":"fr-FR-DeniseNeural","es":"es-ES-ElviraNeural"}
    voice = VOICES.get(lang, VOICES["vi"])
    async def run():
        c = edge_tts.Communicate(text, voice)
        await c.save(out_file)
    asyncio.run(run())
    return True

errors = []
for fn, name in [(try_xtts,"xtts"), (try_edge_tts,"edge_tts"), (try_pyttsx3,"pyttsx3"), (try_espeak,"espeak")]:
    try:
        fn()
        print(json.dumps({"ok":True,"engine":name}))
        sys.exit(0)
    except Exception as e:
        errors.append(f"{name}: {e}")

print(json.dumps({"ok":False,"errors":errors}), file=sys.stderr)
sys.exit(1)
