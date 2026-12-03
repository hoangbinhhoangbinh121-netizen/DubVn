import sys,json
from faster_whisper import WhisperModel
m=WhisperModel(sys.argv[2],device='cpu',compute_type='int8')
segs,_=m.transcribe(sys.argv[1],vad_filter=True,beam_size=1)
print(json.dumps([{'s':x.start,'e':x.end,'t':x.text.strip()} for x in segs]))
