"""Return PortAudio microphone names and IDs without loading Whisper."""
import json
import sounddevice as sd
from audio_devices import list_input_devices
print(json.dumps({'default': int(sd.default.device[0]), 'items': list_input_devices(sd)}, ensure_ascii=False))
