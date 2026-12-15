# Criterios de estabilidad

La versión 0.9.0 es una candidata avanzada, no una declaración de compatibilidad universal.

| Área | Validación exigida |
|---|---|
| Biblioteca | Registro por ruta, respaldo de metadatos, recuperación, eliminación no destructiva, verificación de descargas. |
| API | Autenticación, revocación, modelo autorizado, rechazo de URLs remotas, cola y cancelación, compatibilidad v1. |
| Inferencia CPU | Chat real con Qwen3 0.6B, streaming, dos clientes reutilizan el PID y embeddings con modelo MiniLM. |
| Instalador | Pruebas del binario empaquetado, icono, interfaz, recursos y extracción del paquete oficial con tar del sistema. |
| Actualización | Selección de versión oficial, digest, reanudación, rechazo de archivo manipulado, cierre sin interrumpir trabajo ajeno. |
| GPU | Prueba física con CUDA/Vulkan, memoria y controladores; CPU como alternativa. |
| Visión | Probar modelo y proyector concretos; verificar dimensiones y resultados. |
| Audio | Prueba de whisper-cli con WAV y Piper con una voz compatible. |
| RAG | Selección de documentos, recuperación y embeddings; verificar que las respuestas citen fragmentos correctos. |

Para promover a 1.0.0 se exige completar las pruebas de regresión y al menos una prueba real del ciclo de actualización en Windows. GPU, visión y audio deben documentar matrices de componentes probados o mantenerse explícitamente como capacidades experimentales. No se deben etiquetar como comprobadas capacidades que solo tienen pruebas simuladas.
