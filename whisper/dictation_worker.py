"""Low-latency local dictation worker. JSONL commands in; partial/final transcripts out."""
import json
import os
import queue
import sys
import threading

for stream in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(encoding="utf-8", errors="replace")


_emit_lock = threading.Lock()


def emit(kind, **data):
    with _emit_lock:
        print(json.dumps({"type": kind, **data}, ensure_ascii=False), flush=True)


def transcript_prompt(language):
    prompts = {
        "es": "Conversación en español. TalkToPi, Pi, Whisper, agentes, llamada, chat.",
        "en": "Conversation in English. TalkToPi, Pi, Whisper, agents, call, chat.",
        "pt": "Conversa em português. TalkToPi, Pi, Whisper, agentes, chamada, chat.",
        "zh": "简体中文对话。TalkToPi、Pi、Whisper、智能体、通话、聊天。",
        "ja": "日本語の会話。TalkToPi、Pi、Whisper、エージェント、通話、チャット。",
        "ru": "Разговор на русском языке. TalkToPi, Pi, Whisper, агенты, звонок, чат.",
        "fr": "Conversation en français. TalkToPi, Pi, Whisper, agents, appel, chat.",
    }
    try:
        names = json.loads(os.environ.get("TALKTOPI_AGENT_NAMES", "[]"))
    except (TypeError, ValueError):
        names = []
    names = [str(name) for name in names if isinstance(name, str) and name.strip()]
    vocabulary = f" Agent names: {', '.join(names)}." if names else ""
    return prompts.get(language, prompts["es"]) + vocabulary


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
    stop_requested = False

    language = os.environ.get("TALKTOPI_DICTATION_LANGUAGE", "es")
    if language not in {"es", "en", "pt", "zh", "ja", "ru", "fr"}:
        language = "es"

    def transcribe(samples, partial):
        audio = np.concatenate(samples).astype(np.float32)
        segments, _ = model.transcribe(
            audio,
            language=language,
            beam_size=1,
            vad_filter=not partial,
            condition_on_previous_text=False,
            initial_prompt=transcript_prompt(language),
        )
        return " ".join(segment.text.strip() for segment in segments).strip()

    transcription_tasks = queue.Queue()
    partial_lock = threading.Lock()
    partial_pending = False
    stable_text = {}
    utterance_id = 0

    def enqueue_partial(samples, current_id):
        nonlocal partial_pending
        with partial_lock:
            if partial_pending:
                return
            partial_pending = True
        transcription_tasks.put(("partial", samples, current_id))

    def transcribe_worker():
        nonlocal partial_pending
        while True:
            task = transcription_tasks.get()
            try:
                if task is None:
                    return
                kind, samples, current_id = task
                emit("state", value="Transcribiendo en directo…" if kind == "partial" else "Transcribiendo frase…")
                try:
                    text = transcribe(samples, kind == "partial")
                    if text and kind == "partial":
                        stable_text[current_id] = merge_text(stable_text.get(current_id, ""), text)
                        emit("partial", text=stable_text[current_id])
                    elif text:
                        emit("final", text=text)
                except Exception as error:
                    label = "en la transcripción en directo" if kind == "partial" else "al finalizar la transcripción"
                    emit("warning", message=f"Error {label}: {error}")
                finally:
                    if kind == "partial":
                        with partial_lock:
                            partial_pending = False
                    else:
                        stable_text.pop(current_id, None)
                    emit("state", value="Escuchando…")
            finally:
                transcription_tasks.task_done()

    transcriber = threading.Thread(target=transcribe_worker, daemon=True)
    transcriber.start()

    def finish_utterance():
        nonlocal voice, silence, voiced, last_partial_frame, utterance_id
        if voiced >= 4 and voice:
            transcription_tasks.put(("final", voice.copy(), utterance_id))
            utterance_id += 1
        voice = []
        silence = voiced = last_partial_frame = 0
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
            # Transcribe only the newly spoken ~0.7 seconds, with a short overlap; this avoids
            # repeatedly reprocessing the entire sentence and accumulating latency.
            if voiced >= 6 and len(voice) - last_partial_frame >= 7:
                start = max(0, last_partial_frame - 4)
                recent = voice[start:]
                last_partial_frame = len(voice)
                enqueue_partial(recent, utterance_id)
            if silence >= 8:
                finish_utterance()
    finally:
        if stream:
            stream.stop()
            stream.close()
    transcription_tasks.join()
    transcription_tasks.put(None)
    transcription_tasks.join()
    transcriber.join(timeout=5)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        emit("error", message=str(error))
        raise
