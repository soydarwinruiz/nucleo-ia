# Protocolo y API de Núcleo IA

El protocolo privado v1 utiliza loopback, prueba HMAC, clave aleatoria por perfil y una cola única. El mismo puerto se deriva de la carpeta de usuario %APPDATA%\DocenTech\NucleoIA para conservar la compatibilidad. El archivo de configuración del motor no se comparte en la red. Los clientes antiguos conservan el comportamiento JSON; los clientes avanzados negocian la característica 2 y solicitan un reinicio del proceso solo cuando está libre.

## API pública local (opcional)

Habilita la API desde la interfaz. Usa la dirección base que se muestra (http://127.0.0.1:PUERTO/v1) y el Bearer token individual, no la clave interna. No se permite Origin, peticiones desde navegadores remotos ni enlaces a imágenes externas. La API está desactivada inicialmente.

- GET /v1/models: lista identificadores de modelos registrados permitidos por la credencial.
- POST /v1/chat/completions: model, messages, stream, temperature, top_p, max_tokens, response_format, stop, seed, tools y tool_choice admitidos según el modelo. Content de texto; visión solo con PNG/JPEG/WebP en data URI y proyector configurado. El servidor no ejecuta las herramientas.
- POST /v1/embeddings: model de embeddings, input de texto o lista, encoding_format float.
- Los streams usan SSE con comentarios de estado y eventos de chat completions. No todos los campos de la API comercial se implementan; no hay Responses API, audio por HTTP, subida de archivos, ni CORS.
- Cada credencial tiene nombre, perfil, modelos permitidos y scopes chat/embeddings. La clave se muestra una vez; se conserva su hash. La revocación se aplica a las nuevas peticiones.
- La cola admite hasta ocho solicitudes esperando, una inferencia activa y un modelo en memoria. La memoria se libera después de cinco minutos sin uso; con API habilitada el puerto puede seguir escuchando. Un cliente antiguo que ordene cerrar el proceso puede detenerlo; se reinicia al iniciar la aplicación o comprobar conexión.
- No hay servicio Windows permanente. Se puede activar el inicio de la API al acceder a Windows desde una instalación normal.

## SDK

    const {createSharedAI}=require('./sdk');
    const c=createSharedAI(app.getPath('appData'),'app-cliente');
    const r=await c.chat({messages:[{role:'user',content:'Hola'}],stream:false},signal);

La biblioteca central resuelve perfil/modelo, motor, opciones y proyector. Para embeddings usa c.embeddings({input:['texto']},signal) con un perfil de embeddings. El SDK se integra en procesos principales de confianza, nunca en código remoto.

## Seguridad y mantenimiento

Los modelos y ejecutables se autorizan explícitamente y se verifican sus rutas, tamaños y fechas. Las descargas oficiales se verifican con SHA-256. No se ejecutan funciones de herramientas automáticamente. No existe aislamiento frente a software malicioso con la misma cuenta de Windows. No expongas el puerto, las claves o los archivos del perfil a otras personas. Para cambiar/eliminar archivos compartidos se reserva mantenimiento; si hay trabajos activos no se detiene el motor. Si una terminación anormal deja un llama-server anterior sin cierre confirmado, el núcleo evita iniciar un segundo motor. Cierra el proceso anterior antes de reintentar.
