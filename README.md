# TalkToPi

App de escritorio para tener chats privados y llamadas de voz con agentes Pi en tus proyectos. Pi se ejecuta en modo RPC en la carpeta de cada chat, con tu modelo y credenciales configurados en Pi (sin Groq).

## Ejecutar

Para desarrollar: Node.js 22.19 o superior; Python 3.10–3.12 y Git son necesarios si quieres probar voz y Control de versiones en modo desarrollo. Pi CLI se incluye como dependencia. En desarrollo puedes sobrescribir Pi con `PI_EXE_PATH` y Python con `TALKTOPI_PYTHON`.

```sh
npm install
python -m venv .venv
.venv/Scripts/python -m pip install -r whisper/requirements.txt
npm run electron:dev
```

`npm run build` verifica TypeScript y genera la interfaz. `npm run dist:win` prepara automáticamente un Python portátil con las dependencias de voz y Git portátil, y crea el instalador Windows NSIS en `release/` con Pi incluido. La preparación necesita conexión a internet durante la compilación, pero no requiere tener Python ni Git instalados en el equipo de compilación. El instalador no necesita que el usuario instale esas herramientas.

## Chats y sesiones

- **+** junto a «Mensajes directos» agrega otro agente con nombre y perfil de voz propios. Cada contacto tiene su propio **ID de sesión Pi**, carpeta de proyecto y chat personal (solo tú y ese agente). Puedes escribirle sin estar en una llamada.
- Los chats personales, grupos, mensajes, IDs y opciones de audio se guardan en `chats.json` dentro del directorio de datos de TalkToPi de Electron. Los archivos de sesión Pi nuevos se guardan bajo `sessions/` en ese mismo directorio. Cada grupo guarda **un ID de sesión por agente**, separado de su chat personal. No borres esa carpeta si quieres conservarlos. En «Detalles» puedes ver los IDs.
- Puedes cambiar la carpeta de un agente desde **Proyecto de…**, incluso si ya tiene mensajes: sal de su llamada y espera a que termine de responder. Su historial visible y, en sesiones nuevas, su ID de sesión Pi se conservan; TalkToPi reinicia sus procesos de Pi en la carpeta nueva. En un grupo, abre **Proyectos del grupo → Detalles** y elige la carpeta de cada agente por separado. El chat inicial heredado (`talktopi-primary`) es la excepción: al cambiar su carpeta se crea una nueva sesión Pi, aunque sus mensajes visibles se conservan.
- Los agentes usan Pi RPC y pueden ejecutar herramientas y modificar archivos. La carpeta del chat es su directorio de trabajo, **no un sandbox**: Pi hereda los permisos de Windows de TalkToPi. TalkToPi pide autorización para comandos de terminal potencialmente destructivos y escrituras fuera del proyecto, pero esto no sustituye un sandbox del sistema. Ejecuta TalkToPi como usuario normal y verifica las acciones.

## Llamadas

Puedes iniciar una llamada desde cualquier chat. Mientras Pi y Faster Whisper cargan aparece «Llamando…» y suena el tono; solo al estar listos se detiene, suena el efecto de entrada y saluda el agente. Puedes cancelar la llamada. El efecto de salida suena al colgar.

Al **invitar un segundo agente** se crea un grupo guardado aparte de los chats personales. El grupo puede seguir usándose por texto después de colgar y se puede volver a llamar desde su chat. Los mosaicos muestran solo participantes reales; sacarlos de la llamada no elimina el grupo ni sus historiales. La llamada tiene vista ampliada y vista con chat debajo.

En el **chat grupal**, `@Luna` dirige el mensaje a Luna; para nombres numerados usa `@Luna-2` (en «Detalles» puedes pulsar la mención para insertarla). Varias menciones piden respuesta a varios agentes. Sin `@`, responde el mosaico seleccionado o el primer agente del grupo. Todos los mensajes y respuestas se guardan en el grupo; cuando un agente recibe su siguiente turno, se le entrega el historial compartido que aún no ha visto. **No se hacen llamadas al modelo para agentes no mencionados**, para ahorrar tokens. En el chat personal los mensajes solo van a su agente y no se muestran los del grupo.

**Toca un mosaico para dirigirle la voz**; también puedes empezar diciendo «Luna, …» u «Oye Luna, …». Whisper transcribe y TalkToPi inserta automáticamente `@Luna` en el mensaje visible del grupo. Cada Pi recibe una instrucción de identidad con el nombre permanente de su chat. Si varios agentes responden, sus voces se reproducen por turnos.

La transcripción usa Faster Whisper `small` local; el micrófono se pausa mientras un participante trabaja o habla para evitar eco. La detección inicial de voz se basa en un umbral de energía, por lo que el ruido ambiente puede producir falsos positivos. En «Dispositivos de audio» eliges el micrófono y la salida; la salida se usa para los sonidos y las voces.

Cada chat conserva el nombre, voz española y pitch asignados al crearlo. Se distribuyen primero las 8 voces Edge Neural distintas; después se reutilizan solo con tonos suaves distintos (**0,96×, 0,98×, 1×, 1,02× y 1,04×**). Ni la pareja voz+pitch ni la pareja acento+pitch se repiten entre chats nuevos; al agotarse las combinaciones se muestra un aviso. Puedes cambiar el motor a Google gTTS, que solo ofrece variantes de acento, no voces de actores diferentes. El texto hablado se envía al servicio online elegido para sintetizar el audio. Se hablan hasta 450 caracteres de cada respuesta; el texto completo queda en el chat. La distribución actual del instalador está configurada para Windows x64. El instalador incluye Python y las dependencias de voz, y usa Git portátil para el panel de Control de versiones. No hace falta instalar estas herramientas ni tener permisos de administrador. Faster Whisper descarga el modelo elegido cuando se usa por primera vez, por lo que la primera transcripción requiere conexión a internet y espacio en disco. Las voces Edge/Google también necesitan conexión; para conversar se requiere además una cuenta de proveedor configurada en Pi. Iniciar un proyecto puede requerir sus herramientas de desarrollo propias (por ejemplo Node, Cargo o Go), que TalkToPi no instala.

## Copias de seguridad y configuración inicial

En el primer inicio aparece una guía para conectar un proveedor, preparar voz/transcripción y elegir un proyecto. Las credenciales de proveedor se administran en Pi y quedan en este dispositivo. En **Configuración → Datos y copias** puedes exportar chats y grupos a JSON o restaurarlos; antes de restaurar, TalkToPi conserva automáticamente una copia de los datos actuales.
