"""Transcribe a short TalkToPi voice dictation with the configured local Whisper model."""
import json
import os
import sys


def main():
    if len(sys.argv) < 2:
        raise ValueError("Falta el archivo de audio que se va a transcribir.")
    from faster_whisper import WhisperModel

    model_name = os.environ.get("TALKTOPI_WHISPER_MODEL", "small")
    model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=2)
    segments, _ = model.transcribe(
        sys.argv[1],
        language="es",
        beam_size=3,
        vad_filter=True,
        condition_on_previous_text=False,
        initial_prompt="Conversación en español. TalkToPi, Pi, Whisper, agentes, llamada, chat.",
    )
    text = " ".join(segment.text.strip() for segment in segments).strip()
    print(json.dumps({"text": text}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))
        raise SystemExit(1)
