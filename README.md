# Núcleo IA

<img src="brand/logo.svg" alt="Símbolo de Núcleo IA" width="100">

Motor universal y administrador de inteligencia artificial local. **0.9.0: versión candidata avanzada para Windows x64.** No incluye modelos en el instalador ni cobra por las generaciones locales.

## Primer inicio

1. En Inicio, detecta modelos y motores locales o selecciona un GGUF y llama-server manualmente. La biblioteca conserva las rutas originales.
2. En Mis modelos, elige el modelo predeterminado. Para visión, asocia su proyector GGUF correspondiente; para embeddings, configura un modelo de ese tipo y el pooling recomendado por su autor.
3. En Chat local, prueba texto. Puedes activar el historial local, adjuntar una imagen con un modelo de visión o seleccionar documentos de texto.
4. En API y aplicaciones, habilita el servidor y crea una credencial individual para cada cliente. Copia la dirección base y la clave. El servidor escucha únicamente en loopback.

## Funciones

- Catálogo fijo y buscador de repositorios públicos GGUF en Hugging Face, selección de variantes individuales, licencia, tamaño y SHA-256. Descargas reanudables y verificadas. No se descargan automáticamente repositorios restringidos o modelos partidos.
- Biblioteca sin copias al importar, reparación de rutas, detección de duplicados por SHA-256, migración mediante copia verificada y exportación de referencias. Las migraciones conservan el original. El archivo de biblioteca tiene una copia de recuperación.
- Motor llama.cpp CPU, Vulkan y CUDA 12.4 desde paquetes oficiales fijados por huella. Detección de CPU, RAM y GPU, sugerencias de contexto/hilos y ajuste de capas GPU. CUDA/Vulkan dependen del hardware y los controladores instalados.
- Chat streaming, Markdown básico y bloques de código, historial opcional, imagen local con proyector compatible, cancelación y límites de salida.
- Documentos TXT, MD, CSV, JSON y LOG UTF-8, recuperación léxica y reranking por embeddings opcionales. No indexa PDF o DOCX directamente en esta versión. No consulta servicios externos.
- Audio local: adaptadores para whisper-cli (WAV y modelo BIN) y Piper (ejecutable, voz ONNX y JSON de configuración). Se seleccionan componentes existentes de confianza; no vienen en el instalador.
- API compatible con un subconjunto de la interfaz OpenAI: modelos, chat, streaming, embeddings y herramientas declarativas según el modelo. No ejecuta herramientas, comandos ni URLs.
- Diagnóstico, contadores de solicitudes y benchmark de generación.
- Actualizaciones desde GitHub: búsqueda al iniciar y cada seis horas, descarga verificada automática y aplicación al cerrar (instalador normal, si no hay trabajo activo). Preferencias configurables. Portable: descarga automática y activación explícita de la nueva copia. Las versiones previas a 0.9.0 requieren una instalación manual inicial.

## API local y SDK

La dirección base aparece en API y aplicaciones. Usa una credencial creada allí, no el token interno del proceso. Las credenciales se almacenan como hashes, se pueden revocar y restringir a modelos y operaciones. Las claves solo se muestran al crearlas. La revocación bloquea nuevas solicitudes; no cancela solicitudes ya admitidas.

    curl http://127.0.0.1:PUERTO/v1/models -H "Authorization: Bearer CLAVE"

En el proceso principal de Electron, también puedes integrar el SDK:

    const {createSharedAI}=require('./sdk');
    const ia=createSharedAI(app.getPath('appData'),'app-cliente');
    const r=await ia.chat({messages:[{role:'user',content:'Hola'}],stream:false},signal);
    const data=await r.json();

Consulta [PROTOCOLO.md](PROTOCOLO.md) y [VALIDACION.md](VALIDACION.md). No expongas claves en un renderer ni a servicios públicos. El token interno conserva la compatibilidad con clientes del mismo usuario; no hay aislamiento frente a malware que se ejecute con esa cuenta.

## Desarrollo

    npm ci
    npm test
    npm start
    npm run dist:win

El instalador no está firmado. GitHub Actions valida las pruebas unitarias en Windows/Linux, el ejecutable empaquetado y la inferencia CPU real. Los modos GPU, visión y audio requieren pruebas con los componentes y el hardware del usuario. No se anuncian como validados universalmente. La licencia MIT del proyecto no reemplaza las licencias de motores y modelos.
