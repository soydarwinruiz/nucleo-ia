# Núcleo IA · protocolo local v1

Motor local independiente del proceso gráfico. Los clientes compatibles utilizan el mismo protocolo y una instancia bajo demanda. La exclusión se obtiene con un puerto de loopback único derivado de la carpeta privada del usuario; no se inicia un segundo motor si el puerto está ocupado. Se utiliza una clave aleatoria por perfil y prueba HMAC antes de enviar datos. No hay API pública en la red ni servicio permanente de Windows.

## Integración de aplicaciones de escritorio

- En el proceso principal de Electron: require('./nucleo-ia'); createClient({root:sharedRoot(app.getPath('appData'))}).
- La aplicación debe haber autorizado el ejecutable llama-server y un modelo GGUF local completo. Enviar a client.chat({engine:rutaAbsoluta,model:rutaAbsoluta}, {messages:[{role:'user',content:'...'}],stream:false}, signal). Respuesta compatible con chat completions. Para SSE usar stream:true; los eventos adicionales {nucleo: "..."} indican cola/carga. La aplicación conserva sus prompts y revisa resultados.
- client.status() no inicia el motor. client.stopIfIdle() confirma la liberación sin cancelar trabajos ajenos. Para modificar o borrar los archivos compartidos se debe utilizar client.withMaintenance(async signal => {...}), que rechaza si hay solicitudes en curso.
- El núcleo valida selección, procesa una generación a la vez, aplica una cola limitada, cancela al desconectarse el solicitante, reutiliza el modelo si coincide y cambia de modelo solo entre solicitudes. Se apaga tras cinco minutos sin trabajo. No elimina archivos de IA por sí mismo.
- En Windows la carpeta habitual del componente es %APPDATA%\DocenTech\NucleoIA. El modelo sigue donde ya estaba. No compartas clave-v1; las aplicaciones del mismo usuario son de confianza. El token no es una barrera frente a software malicioso ejecutado con esa misma cuenta.
- Si un proceso termina de manera anormal y queda un llama-server sin cierre confirmado, el núcleo falla de forma segura en lugar de iniciar otro. Cierra ese motor desde el Administrador de tareas y vuelve a intentar. Si el registro motor-v1.json contiene pending:true y confirmaste que no queda ningún llama-server del núcleo, puedes retirar solo ese registro con todos los clientes cerrados.
- La actualización o desinstalación del programa que inició el proceso independiente puede requerir que el núcleo esté inactivo. No se debe cerrar el motor durante una solicitud de otra aplicación. Los clientes deben utilizar versiones compatibles del protocolo.
