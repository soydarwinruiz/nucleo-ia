# Núcleo IA — DocenTech

Administrador de inteligencia artificial local para Windows. Versión piloto 0.1.0. No contiene modelos ni cobra por las generaciones.

- **Inicio → Detectar IA instalada** busca Tiza / Planeador Docente en APPDATA. Revisa y registra los modelos y ejecutable detectados. No copia ni descarga de nuevo. Para otras carpetas: Importar GGUF y Elegir motor existente.
- **Catálogo**: Qwen3 4B/8B con SHA-256 fijado, Qwen2.5 Coder 7B y Qwen3.5 4B (experimentales, metadatos de revisión pública y SHA-256 consultados antes de descargar). No se requiere cuenta de inferencia. Cada modelo conserva su licencia.
- **Mis modelos**: registro por ruta real, predeterminado, chat y retirada no destructiva. Solo los archivos descargados por el administrador se pueden borrar, con confirmación y reserva de mantenimiento.
- **Configuración**: reutiliza llama-server o instala el motor CPU Windows x64 b12815 verificado. Descargas reanudables. La carpeta de nuevas descargas se puede cambiar.
- **Chat**: texto, conversación en memoria, cola y cancelación.
- **Aplicaciones**: perfiles locales para futuras versiones de los clientes.

## Integración
El proceso independiente v1 es el mismo de Tiza 2.12 y Trazo 1.10. Se comparte DocenTech/NucleoIA, autenticación y cola. Las versiones actuales de los clientes conservan su selección propia; para usar perfiles centrales deben integrar sdk.js, library.js, catalog.js y nucleo-ia.js en el proceso principal de Electron.

    const {createSharedAI}=require('./sdk');
    const ia=createSharedAI(app.getPath('appData'),'tiza');
    const r=await ia.chat({messages:[{role:'user',content:'Devuelve JSON con una propuesta de clase.'}],stream:false},signal);
    const data=await r.json();

Consulta PROTOCOLO.md. No expongas tokens al renderer. Las aplicaciones bajo el mismo usuario son de confianza; no hay aislamiento frente a malware de esa cuenta. No se instala un servicio permanente.

## Desarrollo

    npm ci
    npm test
    npm start
    npm run dist:win

GitHub Actions valida Windows y Linux, compila instaladores de Windows x64 y comprueba el arranque del núcleo y las pantallas Inicio, Catálogo y Biblioteca desde el ejecutable empaquetado. Publicación preliminar tras pruebas. Ejecutables sin firma; no incluye aún autoactualización, visión, voz, selección de GPU ni autorizaciones granulares. No se modifican automáticamente los clientes existentes.

Licencia MIT del proyecto; motor y modelos conservan sus propias licencias.
