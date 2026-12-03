"""Long-lived TTS process; requests and responses use JSON Lines on stdio."""
import asyncio
import base64
import io
import json
import sys

ACCENTS = {'com', 'es', 'com.mx', 'com.ar'}
VOICES = {
    'es-ES-ElviraNeural', 'es-ES-AlvaroNeural',
    'es-MX-DaliaNeural', 'es-MX-JorgeNeural',
    'es-AR-ElenaNeural', 'es-AR-TomasNeural',
    'es-CO-SalomeNeural', 'es-CO-GonzaloNeural',
}

async def make_audio(engine, voice, accent, text):
    output = io.BytesIO()
    if engine == 'edge' and voice in VOICES:
        import edge_tts
        async for chunk in edge_tts.Communicate(text, voice=voice).stream():
            if chunk['type'] == 'audio':
                output.write(chunk['data'])
    elif engine == 'google' and accent in ACCENTS:
        from gtts import gTTS
        gTTS(text=text, lang='es', tld=accent, slow=False).write_to_fp(output)
    else:
        raise ValueError('Voz o motor no admitido')
    audio = output.getvalue()
    if not audio:
        raise ValueError('El proveedor no devolvió audio')
    return audio

async def main():
    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            text = request.get('text', '')
            if not isinstance(text, str) or not text.strip() or len(text) > 450:
                raise ValueError('Texto inválido')
            audio = await make_audio(request.get('engine'), request.get('voice'), request.get('accent'), text)
            response = {'id': request['id'], 'audio': base64.b64encode(audio).decode('ascii')}
        except Exception as error:
            response = {'id': request.get('id'), 'error': str(error)}
        sys.stdout.write(json.dumps(response, ensure_ascii=False) + '\n')
        sys.stdout.flush()

if __name__ == '__main__':
    asyncio.run(main())
