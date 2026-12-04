"""Low-latency local dictation worker. JSONL commands in; partial/final transcripts out."""
import json
import os
import queue
import sys
import threading

for stream in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(encoding="utf-8", errors="replace")


def emit(kind, **data):
    print(json.dumps({"type": kind, **data}, ensure_ascii=False), flush=True)


def merge_text(previous, current):
    old = previous.split()
    new = current.split()
    for overlap in range(min(len(old), len(new)), 0, -1):
        if [word.lower() for word in old[-overlap:]] == [word.lower() for word in new[:overlap]]:
            new = new[overlap:]
            break
    return " ".join(old + new).strip()


def main():
    stream = None
    try:
        import numpy as np
        import sounddevice as sd
        from faster_whisper import WhisperModel

        frames = queue.Queue(maxsize=300)
        commands = queue.Queue()

        def receive_commands():
            for line in sys.stdin:
                try:
                    commands.put(json.loads(line))
                except ValueError:
                    pass
            commands.put({"type": "stop"})

        threading.Thread(target=receive_commands, daemon=True).start()

        def capture(data, count, timing, status):
            try:
                frames.put_nowait(data[:, 0].copy())
            except queue.Full:
                pass

        device = int(os.environ["TALKTOPI_INPUT_DEVICE"]) if os.environ.get("TALKTOPI_INPUT_DEVICE") else None
        # Open the mic before loading weights so the user's first words are buffered, not lost.
        stream = sd.InputStream(device=device, samplerate=16000, channels=1, dtype="float32", blocksize=1600, callback=capture)
        stream.start()
        emit("state", value="Cargando Whisper · el micrófono ya está escuchando…")
        model_name = os.environ.get("TALKTOPI_DICTATION_MODEL", "tiny")
        model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=max(2, min(4, os.cpu_count() or 2)))
        emit("ready")
    except Exception as error:
        emit("error", message=f"No se pudo preparar el dictado local: {error}")
        if stream:
            stream.stop()
            stream.close()
        return 2

    voice = []
    silence = 0
    voiced = 0
    noise_floor = 0.001
    last_partial_frame = 0
    stable_text = ""
    stop_requested = False

    def transcribe(samples, partial):
        audio = np.concatenate(samples).astype(np.float32)
        segments, _ = model.transcribe(
            audio,
            language="es",
            beam_size=1,
            vad_filter=not partial,
            condition_on_previous_text=False,
            initial_prompt="Conversación en español. TalkToPi, Pi, Whisper, agentes, llamada, chat.",
        )
        return " ".join(segment.text.strip() for segment in segments).strip()

    def finish_utterance():
        nonlocal voice, silence, voiced, last_partial_frame, stable_text
        if voiced >= 4 and voice:
            emit("state", value="Transcribiendo frase…")
            try:
                text = transcribe(voice, False)
                if text:
                    emit("final", text=text)
            except Exception as error:
                emit("warning", message=f"Error al finalizar la transcripción: {error}")
        voice = []
        silence = voiced = last_partial_frame = 0
        stable_text = ""
        emit("state", value="Escuchando…")

    try:
        while True:
            try:
                while True:
                    if commands.get_nowait().get("type") == "stop":
                        stop_requested = True
                        break
            except queue.Empty:
                pass
            if stop_requested:
                if voice:
                    finish_utterance()
                break
            try:
                block = frames.get(timeout=0.1)
            except queue.Empty:
                continue
            rms = float(np.sqrt(np.mean(np.square(block))))
            threshold = max(0.003, noise_floor * 3)
            if not voice and rms < threshold:
                noise_floor = 0.98 * noise_floor + 0.02 * rms
                continue
            voice.append(block)
            if rms >= threshold:
                voiced += 1
                silence = 0
            else:
                silence += 1
            # Transcribe only the newly spoken ~1 second, with a short overlap; this avoids
            # repeatedly reprocessing the entire sentence and accumulating latency.
            if voiced >= 6 and len(voice) - last_partial_frame >= 10:
                start = max(0, last_partial_frame - 4)
                recent = voice[start:]
                last_partial_frame = len(voice)
                emit("state", value="Transcribiendo en directo…")
                try:
                    new_text = transcribe(recent, True)
                    if new_text:
                        stable_text = merge_text(stable_text, new_text)
                        emit("partial", text=stable_text)
                except Exception as error:
                    emit("warning", message=f"Error en transcripción en directo: {error}")
                emit("state", value="Escuchando…")
            if silence >= 8:
                finish_utterance()
    finally:
        if stream:
            stream.stop()
            stream.close()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        emit("error", message=str(error))
        raise
