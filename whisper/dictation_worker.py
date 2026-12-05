"""Low-latency local Moonshine Voice dictation worker. JSONL commands in; events out."""
import json
import os
import queue
import sys

for stream in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(encoding="utf-8", errors="replace")


def emit(kind, **data):
    print(json.dumps({"type": kind, **data}, ensure_ascii=False), flush=True)


def main():
    audio_stream = None
    transcriber = None
    moonshine_stream = None
    try:
        import numpy as np
        import sounddevice as sd
        from moonshine_voice import Error, LineCompleted, LineTextChanged, Transcriber, get_model_for_language, supported_languages

        frames = queue.Queue(maxsize=600)
        commands = queue.Queue()

        def receive_commands():
            for line in sys.stdin:
                try:
                    commands.put(json.loads(line))
                except ValueError:
                    pass
            commands.put({"type": "stop"})

        import threading
        threading.Thread(target=receive_commands, daemon=True).start()

        def capture(data, count, timing, status):
            try:
                frames.put_nowait(data[:, 0].copy())
            except queue.Full:
                pass

        device = int(os.environ["TALKTOPI_INPUT_DEVICE"]) if os.environ.get("TALKTOPI_INPUT_DEVICE") else None
        # Start capture before model loading; audio is buffered while Moonshine's model is prepared.
        audio_stream = sd.InputStream(device=device, samplerate=16000, channels=1, dtype="float32", blocksize=1600, callback=capture)
        audio_stream.start()
        emit("state", value="Cargando Moonshine Voice · el micrófono ya está escuchando…")

        language = os.environ.get("TALKTOPI_DICTATION_LANGUAGE", "es").split("-")[0].lower()
        if language not in supported_languages():
            language = "es"
        try:
            agent_names = json.loads(os.environ.get("TALKTOPI_AGENT_NAMES", "[]"))
        except (TypeError, ValueError):
            agent_names = []
        agent_names = [str(name).strip() for name in agent_names if isinstance(name, str) and name.strip()]

        last_progress = [-1]
        def report_progress(fraction, filename):
            percent = round(fraction * 100)
            if percent >= 100 or percent - last_progress[0] >= 5:
                last_progress[0] = percent
                emit("state", value=f"Descargando Moonshine Voice · {percent}%")

        # Model assets are downloaded on first use and cached by Moonshine Voice.
        from contextlib import redirect_stdout
        with redirect_stdout(sys.stderr):
            model_path, model_arch = get_model_for_language(language, on_progress=report_progress)
            transcriber = Transcriber(model_path, model_arch, update_interval=0.45)
            if agent_names:
                transcriber.set_context(", ".join(agent_names), max_terms=min(64, len(agent_names)))
            moonshine_stream = transcriber.create_stream(update_interval=0.45)

        transcribed = [False]
        def on_transcript(event):
            if isinstance(event, LineTextChanged):
                text = event.line.text.strip()
                if text:
                    transcribed[0] = True
                    emit("state", value="Transcribiendo en directo…")
                    emit("partial", text=text)
            elif isinstance(event, LineCompleted):
                text = event.line.text.strip()
                if text:
                    transcribed[0] = True
                    emit("final", text=text)
            elif isinstance(event, Error):
                emit("warning", message=f"Moonshine Voice: {event.error}")

        moonshine_stream.add_listener(on_transcript)
        moonshine_stream.start()
        emit("ready")
        emit("state", value="Escuchando…")

        stop_requested = False
        while not stop_requested:
            try:
                while True:
                    if commands.get_nowait().get("type") == "stop":
                        stop_requested = True
                        break
            except queue.Empty:
                pass
            if stop_requested:
                break
            try:
                block = frames.get(timeout=0.1)
            except queue.Empty:
                continue
            try:
                moonshine_stream.add_audio(block.tolist(), 16000)
                if transcribed[0]:
                    transcribed[0] = False
                    emit("state", value="Escuchando…")
            except Exception as error:
                emit("warning", message=f"Error al transcribir en directo con Moonshine Voice: {error}")

    except Exception as error:
        emit("error", message=f"No se pudo preparar Moonshine Voice: {error}")
        return 2
    finally:
        if moonshine_stream:
            try:
                moonshine_stream.stop()
                moonshine_stream.close()
            except Exception:
                pass
        if transcriber:
            try:
                transcriber.close()
            except Exception:
                pass
        if audio_stream:
            try:
                audio_stream.stop()
                audio_stream.close()
            except Exception:
                pass
        emit("stopped")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        emit("error", message=str(error))
        raise
