# Núcleo IA

<img src="brand/logo.svg" alt="Símbolo de Núcleo IA" width="100">

Motor de inteligencia artificial local para Windows, con administración de modelos y una interfaz de prueba. Versión piloto 0.1.1. No incluye modelos dentro del instalador ni cobra por las generaciones.

## Funciones

- **Inicio**: estado del motor, memoria, cola de solicitudes y detección de archivos locales.
- **Catálogo**: Qwen3 4B/8B con SHA-256 fijado, Qwen2.5 Coder 7B y Qwen3.5 4B (experimentales, metadatos de revisión pública y SHA-256 consultados antes de descargar). Cada modelo conserva su licencia.
- **Mis modelos**: importar GGUF por referencia, seleccionar el predeterminado y probarlo. Los archivos existentes no se mueven ni se duplican. Solo los archivos descargados por el administrador se pueden borrar, con confirmación y reserva de mantenimiento.
- **Configuración**: reutiliza llama-server existente o instala el motor CPU Windows x64 b12815 verificado. Descargas reanudables y carpeta de almacenamiento configurable.
- **Chat local**: conversación de texto en memoria, cola y cancelación.
- **Aplicaciones**: perfiles configurables para clientes compatibles.

## Integración

Núcleo IA utiliza un proceso de inferencia local v1, autenticado, con una cola de solicitudes y un único modelo activo. Los clientes compatibles pueden usar sdk.js, library.js, catalog.js y nucleo-ia.js en el proceso principal de Electron:

    const {createSharedAI}=require('./sdk');
    const ia=createSharedAI(app.getPath('appData'),'app-cliente');
    const r=await ia.chat({messages:[{role:'user',content:'Devuelve JSON con una respuesta.'}],stream:false},signal);
    const data=await r.json();

Consulta [PROTOCOLO.md](PROTOCOLO.md). No expongas tokens al renderer. Las aplicaciones bajo el mismo usuario son de confianza; no hay aislamiento frente a malware de esa cuenta. No se instala un servicio permanente.

## Desarrollo

    npm ci
    npm test
    npm start
    npm run dist:win

GitHub Actions valida Windows y Linux, compila instaladores Windows x64 y comprueba el núcleo, su icono y las pantallas principales desde el ejecutable empaquetado. Los ejecutables aún no están firmados. La versión piloto no incluye autoactualización, visión, voz, selección de GPU ni autorizaciones granulares.

Licencia MIT del proyecto; motor y modelos conservan sus propias licencias.
