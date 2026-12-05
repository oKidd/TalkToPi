"""TalkToPi microphone: JSONL commands in, JSONL events out. Audio never leaves memory."""
import json
import os
import queue
import sys
import threading
import time

for stream in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(stream, 'reconfigure'):
        stream.reconfigure(encoding='utf-8', errors='replace')

def emit(kind, **data):
    print(json.dumps({'type': kind, **data}, ensure_ascii=False), flush=True)

def transcript_prompt():
    try:
        names = json.loads(os.environ.get('TALKTOPI_AGENT_NAMES', '[]'))
    except (TypeError, ValueError):
        names = []
    names = [str(name) for name in names if isinstance(name, str) and name.strip()]
    vocabulary = f" Nombres de agentes: {', '.join(names)}." if names else ''
    return 'Conversación en español. TalkToPi, Pi, Whisper, agentes, llamada, chat.' + vocabulary

def main():
    try:
        import numpy as np
        import sounddevice as sd
        from audio_devices import list_input_devices
        from faster_whisper import WhisperModel
        model = WhisperModel(os.environ.get('TALKTOPI_WHISPER_MODEL', 'small'), device='cpu', compute_type='int8', cpu_threads=2)
    except Exception as exc:
        emit('error', message=f'Whisper: {exc}')
        return 2
    commands = queue.Queue()
    def receive():
        for line in sys.stdin:
            try: commands.put(json.loads(line))
            except ValueError: pass
        commands.put({'type':'stop'})
    threading.Thread(target=receive, daemon=True).start()
    frames = queue.Queue(maxsize=32)
    stream = None
    enabled = True
    device = int(os.environ['TALKTOPI_INPUT_DEVICE']) if os.environ.get('TALKTOPI_INPUT_DEVICE') else None
    voice = []
    silence = 0
    voiced = 0
    noise_floor = .001
    last_level = 0
    def capture(data, count, timing, status):
        if enabled:
            try: frames.put_nowait(data[:, 0].copy())
            except queue.Full: pass
    def clear():
        nonlocal voice, silence, voiced
        voice = []
        silence = voiced = 0
        while True:
            try: frames.get_nowait()
            except queue.Empty: break
    def open_mic():
        nonlocal stream
        try:
            stream = sd.InputStream(device=device, samplerate=16000, channels=1, dtype='float32', blocksize=1600, callback=capture)
            stream.start()
            emit('ready', device=str(sd.query_devices(device, 'input')['name']), model='small')
        except Exception as exc:
            emit('error', message=f'Micrófono: {exc}')
            stream = None
    emit('model_ready', model='small')
    emit('devices', items=list_input_devices(sd))
    retry = 0
    while True:
        try:
            while True:
                cmd = commands.get_nowait()
                kind = cmd.get('type')
                if kind == 'stop':
                    if stream: stream.close()
                    return 0
                if kind in ('pause','mute'):
                    enabled = False
                    clear()
                    if stream: stream.close(); stream = None
                if kind == 'resume':
                    clear()
                    enabled = True
                    retry = 0
                if kind == 'device':
                    device = cmd.get('id')
                    if stream: stream.close(); stream = None
                    retry = 0
        except queue.Empty: pass
        if enabled and stream is None and time.monotonic() >= retry:
            open_mic()
            retry = time.monotonic() + 5
        try: block = frames.get(timeout=.1)
        except queue.Empty: continue
        if not enabled: continue
        rms = float(np.sqrt(np.mean(np.square(block))))
        if time.monotonic() - last_level > .2:
            emit('level', rms=round(rms, 4))
            last_level = time.monotonic()
        threshold = max(.004, noise_floor * 3)
        if not voice and rms < threshold:
            noise_floor = .98 * noise_floor + .02 * rms
            continue
        voice.append(block)
        if rms >= threshold:
            voiced += 1
            silence = 0
        else: silence += 1
        if len(voice) >= 130 or silence >= 8:
            if voiced >= 4 and enabled:
                emit('state', value='Transcribiendo')
                try:
                    samples = np.concatenate(voice).astype(np.float32)
                    segments, _ = model.transcribe(samples, language='es', beam_size=5, vad_filter=True, condition_on_previous_text=False, initial_prompt=transcript_prompt())
                    text = ' '.join(s.text.strip() for s in segments).strip()
                    if text and enabled: emit('transcript', text=text)
                except Exception as exc: emit('error', message=f'Transcripción: {exc}')
            clear()
            emit('state', value='Escuchando')
        elif voiced >= 4: emit('state', value='Detectando voz')

if __name__ == '__main__':
    try: raise SystemExit(main())
    except Exception as exc:
        emit('error', message=str(exc))
        raise
