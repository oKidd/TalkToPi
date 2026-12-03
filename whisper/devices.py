"""Return PortAudio microphone names and IDs without loading Whisper."""
import json
import sounddevice as sd
print(json.dumps({'default': int(sd.default.device[0]), 'items': [{'id': i, 'name': item['name']} for i, item in enumerate(sd.query_devices()) if item['max_input_channels'] > 0]}, ensure_ascii=False))
