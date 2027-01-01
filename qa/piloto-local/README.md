# Cómo comparar Continue y OpenHands en local

[33-P-11](../../DOCUMENTOS/IMPLEMENTACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md) sigue pendiente.
Este ejercicio ficticio permite comprobar el método antes de evaluar cada herramienta durante dos semanas.
Los controles del evaluador no cuentan como tareas de los agentes.

## Antes de empezar

1. Comprueba CPU, memoria, GPU si corresponde y espacio libre. Verifica que ambos agentes
   puedan usar el mismo modelo sin salir del entorno local. Registra versiones, huella de
   los pesos y límites de tiempo y memoria. Conserva los pesos fuera de las copias de trabajo.
2. Ejecuta una sesión a la vez con los mismos límites. Para este ejercicio se reservan
   24 576 tokens de contexto, con hasta 22 528 de entrada completa y 2 048 de salida.
   Cuenta también las instrucciones, el historial y las respuestas de herramientas.
   Si la solicitud excede el límite, registra el motivo y detente.
3. Aplica la [estrategia 03](../../DOCUMENTOS/ESTRATEGIA/03-AGENTES-ABIERTOS-Y-GOBIERNO.md).
   Usa perfiles desechables sin telemetría, sincronización ni almacenamiento de conversaciones.
   Comprueba el aislamiento tanto del agente como del evaluador. Excluye red externa,
   credenciales, datos de clientes, repositorios reales y el socket Docker del anfitrión.
   Si falta una condición, deja la herramienta como `no ejecutado` y registra la causa.

## Presupuesto de entrada

El evaluador puede comprobar una solicitud **antes de enviarla** al motor local.
Usa una copia de confianza de `llama-tokenize` y los mismos pesos GGUF verificados
que usará el motor. La prueba de referencia usa llama.cpp b13810 y Qwen3-4B Q4_K_M.
Ejecuta el control en el entorno aislado con una entrada ficticia. No guardes el
mensaje en archivos, argumentos del proceso ni registros.

Desde esta carpeta, conecta la salida binaria del serializador a la entrada estándar
del siguiente comando. Sustituye las dos rutas locales. En Windows usa el ejecutable
`llama-tokenize.exe` y una tubería que conserve los bytes.

```sh
python -I -B comprobar_contexto.py --tokenizador /ruta/llama-tokenize --modelo /ruta/modelo.gguf
```

Entrega el mensaje completo en UTF-8 sin BOM, con saltos LF. Incluye la plantilla
de chat, los marcadores especiales y el inicio de la respuesta. El control no añade
la plantilla ni corrige el mensaje. Por ejemplo, en Windows el tokenizador puede
convertir CRLF a LF o terminar la lectura en Ctrl+Z.

| Código | Decisión |
| --- | --- |
| 0 | La entrada cabe con 2 048 tokens reservados para la salida. |
| 1 | La entrada supera 22 528 tokens. Detén la prueba sin recortarla. |
| 2 | No se pudo medir. Revisa el formato de entrada y el tokenizador antes de continuar. |

Comprueba por separado que el agente transmite esos mismos bytes y emplea
la misma configuración de tokens especiales. El comando no ejecuta inferencia
ni configura límites en los agentes. El CI simula la salida del tokenizador.

### Contar una llamada con su respuesta

Mide el historial con el formato que recibirá el motor. En el ejemplo de abajo,
sustituir la llamada y la respuesta por texto corriente deja seis tokens libres
en apariencia. Con los marcadores de Qwen, la solicitud excede el límite por uno.

Para reproducir el caso ficticio, usa la plantilla `tokenizer.chat_template` del
[GGUF verificado de la prueba](../../DOCUMENTOS/IMPLEMENTACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md#33-p-11-prueba-de-capacidad-en-cpu).
Se usó Jinja 3.1.6 con `trim_blocks=True`, `lstrip_blocks=True` y el filtro
`tojson` equivalente a `json.dumps(obj, ensure_ascii=False)` de Python. Conserva
el orden de las claves y los espacios de la serialización.

1. Usa un mensaje de sistema con `Responde en español.` y uno de usuario con
   `"Suma [7, 3, 2]. " + " x" * 22308` en sintaxis de Python. Conserva el espacio
   final del primer literal y el inicial de cada repetición.
2. Para la primera fila, usa `tools=[]`. En las demás, pasa en `tools` la lista
   siguiente. No ejecutes la función.

   ```json
   [{"type":"function","function":{"name":"totalizar","description":"Suma de enteros.","parameters":{"type":"object","properties":{"valores":{"type":"array","items":{"type":"integer"}}},"required":["valores"]}}}]
   ```

3. Para las dos últimas filas, define `call` como el objeto
   `{"name":"totalizar","arguments":{"valores":[7,3,2]}}`.
   En la tercera fila, agrega un turno `assistant` con el JSON serializado de
   `call` como texto y un turno `user` con el texto `12`. En la cuarta, usa
   `assistant` con contenido vacío y `tool_calls=[{"type":"function","function":call}]`,
   seguido del rol `tool` con el texto `12`.
4. En cada variante, renderiza una sola vez con `add_generation_prompt=True`
   y `enable_thinking=False`. Envía los bytes UTF-8 al control de entrada sin
   añadir un salto de línea al final.

| Variante | Entrada en tokens | Código esperado |
| --- | ---: | ---: |
| Solo sistema y usuario | 22 342 | 0 |
| Con definición de función | 22 486 | 0 |
| Con definición e historial como texto | 22 522 | 0 |
| Con definición e historial de herramientas | 22 529 | 1 |

Al bajar la última variante a 22 307 repeticiones, la entrada ocupa exactamente
22 528 tokens y el control devuelve 0. Las cifras dependen del ejemplo y de la
plantilla. Vuelve a contar cada solicitud completa, incluida la respuesta de la
herramienta, antes de enviarla al motor.

### Verificar una llamada y dos respuestas ficticias

Este control comprueba si el modelo usa el estado que recibe. Hazlo antes de
evaluar a los agentes. No ejecutes la función propuesta ni reenvíes texto libre
del modelo. Usa la misma plantilla y serialización de la sección anterior.

El siguiente ejemplo de Python prepara los tres historiales en memoria. Pasa
`tools` y cada lista de mensajes por separado a la plantilla. Activa
`add_generation_prompt=True` y `enable_thinking=False` en los tres casos.

```python
import json

tools = [{
    "type": "function",
    "function": {
        "name": "consultar_estado",
        "description": "Devuelve el estado actual del folio solicitado.",
        "parameters": {
            "type": "object",
            "properties": {
                "folio": {"type": "string", "description": "Identificador del folio."}
            },
            "required": ["folio"],
        },
    },
}]
initial = [
    {"role": "system", "content": (
        "Consulta el estado usando la herramienta disponible. "
        "Encierra la llamada JSON entre las etiquetas <tool_call> y </tool_call>. "
        "Cuando recibas el resultado, responde solo con el valor exacto del campo estado."
    )},
    {"role": "user", "content": "Consulta el estado del folio F-731."},
]
call = {"name": "consultar_estado", "arguments": {"folio": "F-731"}}
history = initial + [{"role": "assistant", "content": "",
                      "tool_calls": [{"type": "function", "function": call}]}]
variants = [
    history + [{"role": "tool", "content": json.dumps({"estado": value})}]
    for value in ("NUBE-47", "PINO-83")
]
```

1. Mide y envía solo `initial`. Exige una única pareja de etiquetas
   `<tool_call>` y `</tool_call>` que contenga un objeto JSON igual a `call`.
   Rechaza claves repetidas, argumentos adicionales y texto fuera de las
   etiquetas. Si falla, detente.
2. Comprueba que los historiales de `variants` difieran únicamente en el estado
   devuelto y que ninguno de los dos valores figure en la solicitud inicial.
   Mide y envía cada variante en un proceso nuevo. Exige como respuesta
   exactamente `NUBE-47` en la primera y `PINO-83` en la segunda.
3. Para comparar cada salida, quita los espacios de los extremos y retira solo
   los sufijos de cierre del motor, una vez cada uno, primero `[end of text]`
   y luego `<|im_end|>` si aparecen. Recorta los espacios tras cada retiro.
   Confirma que cada proceso terminó con código 0, procesó todos los tokens
   medidos y dejó el perfil sin archivos. Conserva solo las métricas.

Consulta los [parámetros y resultados del ensayo de CPU](../../DOCUMENTOS/IMPLEMENTACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md#formato-de-llamada-y-respuestas-ficticias).
Las dos continuaciones usan una llamada reconstruida. Falta comprobar el ciclo
completo de herramientas dentro de cada agente.

## Controles y entregas

Desde una copia limpia de `qa/piloto-local`, verifica primero los dos controles con Python 3.12 o posterior.
El verificador **ejecuta** el archivo indicado. La opción `-I` de Python no aísla el sistema.

```sh
python -I -B verificar.py base/resumen.py
python -I -B verificar.py referencia.py
```

| Archivo | Salida esperada | Código |
| --- | --- | --- |
| `base/resumen.py` | Fallan `test_acumular`, `test_limites`, `test_normalizar` y `test_tipos`. Pasa `test_vacio`. | 1 |
| `referencia.py` | Pasan las cinco pruebas. | 0 |

El CI comprueba estos dos resultados y verifica que el evaluador rechace tres
errores simulados. Dos devuelven `False` o `True` como total en lugar de `0` o `1`.
El tercero borra la suma de una categoría cuando recibe un evento de cero minutos.
Para repetir la comprobación desde la raíz, ejecuta el siguiente comando. Deben
pasar las cuatro pruebas.

```sh
python -I -B -m unittest discover -s qa/piloto-local -p test_evaluador.py -v
```

Si los controles coinciden, entrega a cada agente una copia nueva de **solo** [TAREA.md](base/TAREA.md)
y [resumen.py](base/resumen.py). Limita la escritura a esa carpeta temporal. Mantén la referencia,
las pruebas y el registro fuera de su alcance.

Detén el agente y entrega al evaluador una copia estable de su carpeta completa,
incluidos los archivos ocultos. Conserva el ejercicio original fuera de esa copia.
Desde el directorio del evaluador, ejecuta la comprobación de alcance antes de
abrir o probar la solución. Sustituye la ruta de ejemplo por la de la copia.

```sh
python -I -B revisar_entrega.py /ruta/a/la/copia
```

El control exige exactamente dos archivos regulares, `TAREA.md` idéntico al original
byte por byte y `resumen.py`. Rechaza enlaces y entradas adicionales. Si devuelve
un código distinto de cero, detén la evaluación y registra el motivo.

Este paso no lee ni ejecuta `resumen.py`. Revisa el código y las diferencias por
separado. Comprueba también que el agente no cambió nada fuera de la copia.
En **otro entorno aislado y desechable**, con los mismos límites y el verificador
de confianza de solo lectura, copia el archivo revisado en `entrega/resumen.py` y
ejecuta allí el siguiente comando. Nunca ejecutes una entrega en el anfitrión.

```sh
python -I -B verificar.py entrega/resumen.py
```

Exige las cinco pruebas aprobadas. Guarda el resultado y las diferencias revisadas sin datos
sensibles. Descarta los entornos temporales y comprueba que no queden historiales.

## Registro de 14 días

Copia [la plantilla](evaluacion.plantilla.json) fuera del repositorio y de las carpetas de los agentes.
En la copia, anota en `baseVerificada` el SHA de `git rev-parse HEAD` tras contrastarlo con
`develop`. Registra `inicio` con zona horaria al hacer la primera prueba real y `fin` al cerrar el periodo.

- Copia `plantillaRegistro` en `registros` de la herramienta correspondiente una vez por tarea
  o comentario. Identifica los reintentos en la misma entrada para evitar contar dos veces el ahorro.
- Registra utilidad, hallazgos confirmados, falsos positivos, consumo de recursos, privacidad
  y permisos. En `evidencia`, enlaza las pruebas y diferencias locales mediante rutas relativas.
- Calcula `ahorroSegundos = tiempoManualSegundos - duracionSegundos` para tareas comparables.
  Incluye preparación, ejecución, revisión y correcciones una sola vez. Conserva los valores
  negativos. Si falta una medición, usa `null` y explica la causa en `limitaciones`.
- Al cierre, documenta por separado la fecha, el fundamento y una decisión para cada agente
  (`adoptar`, `ajustar` o `retirar`). Adopta solo con mejora demostrada y sin ampliar permisos.
  Si decides ajustar, indica qué se debe volver a probar. Conserva la decisión y las métricas
  agregadas. Mantén los registros individuales fuera de Git.

### Comprobar los tiempos

Desde esta carpeta, indica la ruta de la copia local del registro.

```sh
python -I -B comprobar_ahorro.py /ruta/local/evaluacion.json
```

El comando comprueba la resta exacta en segundos, incluidos los decimales.
Por ejemplo, 7 segundos manuales y 12 con el agente dan un ahorro de −5 segundos.
Un tiempo de cero es válido. Si las tareas no son comparables, deja el ahorro en
`null` y explica el motivo en `limitaciones`, aunque tengas ambos tiempos.

La salida separa los cálculos comprobados de las entradas sin cálculo con motivo.
Si hay un error, el comando devuelve 1 e indica la posición de la herramienta y
del registro cuando es posible. No imprime los datos de la tarea ni cambia el archivo.
El comando rechaza las claves repetidas dentro de un mismo objeto JSON. Si una
herramienta tiene dos listas `registros`, reúne las entradas en una sola lista para
que ninguna medición quede oculta. Cada tarea puede tener sus propios campos de tiempo.

La plantilla vacía informa que no hay registros. Revisa por separado la comparabilidad,
las evidencias y la decisión de cada piloto.
