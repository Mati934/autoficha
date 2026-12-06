# AutoFicha PTRAC - Inyector de Datos Gubernamental

**Versión actual: 1.2.0** · ver [Versiones](#versiones)

## Instalar y actualizar

**Primera vez**
1. Instala [Git para Windows](https://git-scm.com/download/win) con las opciones por defecto.
2. Abre una terminal en la carpeta donde quieras dejar la extensión (por ejemplo, Documentos) y ejecuta:
   ```
   git clone https://github.com/Mati934/autoficha.git AutoFicha
   ```
3. Copia **`config.json`** dentro de la carpeta `AutoFicha`. Ese archivo trae la clave de Gemini: te lo pasa Mati aparte y nunca se sube al repositorio. El formato está en `config.example.json`.
4. Abre `chrome://extensions` (en Brave `brave://extensions`) y activa **Modo de desarrollador**.
5. Pulsa **Cargar extensión sin empaquetar** y elige la carpeta `AutoFicha`.

**Para actualizar**
Cuando hay una versión nueva publicada, el popup lo avisa con un recuadro amarillo.
1. Haz doble clic en **`actualizar.bat`** dentro de la carpeta. Hace el `git pull`.
2. En `chrome://extensions`, pulsa el botón de recargar (↻) de AutoFicha, o reinicia el navegador.
3. Comprueba que el popup muestre la versión nueva junto al nombre.

`git pull` conserva tu `config.json` y los *valores del operativo* guardados. No cargues la extensión otra vez como nueva: quedarían dos y se perderían los valores.

Si el popup dice "Falta la clave de Gemini", falta `config.json` en la carpeta o está mal escrito.

## Uso rápido

1. Abre el formulario `agregar_ficha` en PTRAC.
2. (Opcional) En **Valores del operativo**, elige lo que es igual en todas las fichas del día: región, comuna, técnica en hembras y en machos, veterinario, etc. Se recuerda para las siguientes fichas. Lo que quede en *Leer de la ficha* lo lee la IA.
3. Elige el PDF y pulsa **Extraer e Inyectar**. Revisa los avisos de la página antes de guardar. La extensión nunca envía el formulario.

## Contexto y Problema

El proceso actual de registro de fichas veterinarias en el portal gubernamental PTRAC requiere la transcripción manual de datos desde un documento PDF (frecuentemente manuscrito) hacia un formulario web. Este proceso manual carece de escalabilidad, es propenso a errores humanos (lectura de caligrafía) y consume demasiado tiempo. Existe una restricción arquitectónica estricta: **no es posible utilizar una base de datos intermedia**. El traspaso debe ser directo desde el documento al portal.

## Solución Arquitectónica

Una extensión de navegador (Chrome/Brave) basada en **Manifest V3**. La extensión actúa como puente entre un modelo fundacional multimodal de Inteligencia Artificial y el DOM del sitio gubernamental.

Se optó por **Vanilla JS** (sin bundlers, sin frameworks como React/Vue) para garantizar la máxima velocidad de ejecución, reducir la superficie de ataque y evitar problemas de compatibilidad con las directivas de seguridad (CSP) del sitio objetivo. 

### Stack Tecnológico

- **Core:** HTML5, CSS3, JavaScript (ES6+).
- **Entorno:** Google Chrome Extension Standard (Manifest V3).
- **Motor de Inferencia:** API de Google Gemini (`gemini-3.5-flash-lite`), con `responseSchema` (Structured Outputs), evidencia por campo y dos lecturas independientes del documento.

## Estructura del Proyecto

```text
inyector-fichas/
├── manifest.json   # Configuración, permisos (activeTab, scripting, storage) y declaración de scripts.
├── config.json     # Clave de Gemini. NO está en git (.gitignore): se entrega aparte.
├── config.example.json # Formato de config.json, sin la clave.
├── actualizar.bat  # Doble clic: git pull para traer la última versión.
├── popup.html      # Interfaz de usuario de la extensión (carga del PDF y valores del operativo).
├── popup.js        # Lógica de la UI, lee el PDF (Base64) y se comunica con el background.
├── operativo.js    # Valores del operativo: formulario del popup y guardado en chrome.storage.
├── catalogo.js     # Opciones del formulario PTRAC que se ofrecen como valores del operativo.
├── background.js   # Service Worker. Orquesta la llamada a la API de Gemini de forma aislada.
├── extraccion.mjs  # Prompt, esquema, validación de evidencia y conciliación de las dos lecturas.
├── extraccion.test.mjs # Pruebas locales con respuestas sintéticas, sin llamar a la API.
└── content.js      # Script inyectado en la página de PTRAC. Manipula el DOM directamente.
ejemplos/           # Fichas reales con su respuesta correcta para medir la precisión (solo local).
herramientas/
└── diagnostico-formulario.js  # Script para la consola: muestra campos, opciones y dependencias del formulario.
```

## Flujo de Ejecución (Data Flow)

1. El usuario abre la extensión estando en la pestaña del formulario web (agregar_ficha).
2. El usuario carga el PDF (popup.html).
3. popup.js convierte el archivo a Base64 y envía un mensaje al background.js.
4. background.js comprueba que la pestaña activa sea PTRAC y que el formulario esté disponible; si es necesario, inyecta el content.js antes de continuar.
5. background.js hace dos peticiones a Gemini con el mismo PDF y un esquema estructurado. Si Gemini responde específicamente que `response_schema` está vacío, reintenta esa lectura en modo JSON sin esquema y lo advierte en pantalla. En ese caso se deben revisar manualmente todos los campos. La segunda lectura vuelve a leer el original con otro orden de inspección, sin recibir la primera respuesta. Cada petición es independiente: no acumula historial de fichas anteriores. Esto implica dos envíos del documento y mayor tiempo y consumo de API.
6. extraccion.mjs exige acuerdo y evidencia segura en ambas lecturas. Comprueba RUT (módulo 11), microchip de 15 dígitos, teléfono móvil, fechas y coherencia de técnica/sexo. Los datos dudosos, contradictorios o inválidos no se envían para completar.
7. content.js completa los datos aceptados, sincroniza las casillas de egreso (también desmarca las anteriores) y muestra un aviso persistente. Distingue campos dudosos no modificados de correcciones de teléfono o inferencias de peso aplicadas, y avisa si se tuvo que usar salida JSON sin esquema. El popup también advierte en todos estos casos. Si un dato aceptado no se pudo inyectar, devuelve un error.

## Valores del operativo

- Un valor fijado reemplaza siempre la lectura de la IA para ese campo, aunque la lectura fuera dudosa.
- Si las dos lecturas coinciden con seguridad en un valor distinto del fijado, se usa el fijado y la página muestra un aviso (por ejemplo, un dueño de otra comuna).
- La técnica quirúrgica se fija por sexo (*Técnica en hembras* y *Técnica en machos*). Solo se aplica si el sexo se leyó con seguridad.
- El *Estado de egreso* se fija activando su casilla. Activarlo sin marcar ninguna opción fija "ninguna".
- Las reglas de coherencia siguen valiendo. Por ejemplo, si se fija *Resultado = Fallecido* y la ficha dice que salió viva, se pide revisión.

## Lectura de casillas y manuscritos

- El PDF se envía directamente para lectura visual, no se convierte únicamente a texto OCR.
- Una raya, tachado o cruz sobre el cuadrado indica selección, aunque sobresalga de sus bordes. Se vincula al cuadrado y su etiqueta impresa, no a su posición ni al número interno del formulario.
- Se exige evidencia de todas las opciones de cada pregunta: marcada, vacía, dudosa o no presente en el PDF. Las preguntas exclusivas no admiten varias selecciones. El estado de egreso admite múltiples casillas.
- El descarte solo resuelve una casilla tenue si hay indicio de trazo y todas las otras opciones están presentes y claramente vacías. Una opción ausente no cuenta como vacía. Las casillas múltiples se evalúan por separado.
- Para números manuscritos se pide comparar la forma del 9 con otros dígitos del mismo documento. En el móvil se aplica la regla de estas fichas: siempre comienza por 9. Si se leyeron ocho dígitos, se antepone 9; si se leyeron nueve, se corrige solo el primero. Los otros ocho deben coincidir en ambas lecturas y ser seguros. Toda corrección se avisa.
- «Teléfono 1/2» no determina fijo/móvil. Un número nacional de nueve dígitos que empieza por 9 se traslada a móvil aunque se haya leído en fijo. Solo se admite fijo con código de área (2 a 7); no se inventa por posición ni por frecuencia. Si hay dos móviles distintos, se pide revisión. Cuando ambas lecturas confirman ausencia de un teléfono, se limpia ese campo para no conservar uno de la ficha anterior.
- El peso con coma clara se respeta. Si la posición falta o es ambigua, ambas lecturas pueden inferirla por especie, raza/tamaño y edad a la fecha de la ficha. Se exige acuerdo, los mismos dígitos originales, alternativas descartadas y especie, raza y nacimiento confirmados, además de una fecha de ficha válida y coincidente. No se reemplaza por el peso promedio de la raza. Si varias posiciones son plausibles, queda para revisión. Los pesos con coma inferida se completan con aviso visible y deben comprobarse antes de guardar.
- No se copia una comuna de obtención que no se leyó.
- Los campos dudosos conservan sus valores previos en el formulario; el aviso lo indica expresamente. Revísalos antes de guardar. La extensión no envía el formulario.
- Dos lecturas del mismo modelo pueden coincidir en un error. Estos controles reducen riesgos, pero no garantizan exactitud ni sustituyen la revisión del original.

## Validación local

Con Node.js 18 o posterior:

```powershell
node --test extraccion.test.mjs
```

Las pruebas usan datos sintéticos para verificar clasificación fijo/móvil, corrección del primer 9, acuerdo y límites de la inferencia de la coma del peso, avisos de cambios aplicados, discrepancias de dígitos, evidencia y descarte de casillas, formato numérico, selección exacta, limpieza de valores anteriores y separación de las dos consultas. No transmiten el PDF de ejemplo ni realizan llamadas reales a Gemini. La precisión visual del modelo debe comprobarse posteriormente comparando su resultado con el original.

## Consideraciones Técnicas Críticas (Reglas para la IA del Editor)

### Asincronía en el DOM (Selects Encadenados):

El campo Comuna (#comuna_dueno_id) depende de Región (#region_dueno_id). Al cambiar la región, la página web dispara una petición de red para cargar las comunas.

**Regla de inyección:** El content.js debe inyectar la región, disparar manualmente un Event('change'), usar un MutationObserver o un retraso asíncrono para esperar a que el DOM se repueble, y luego inyectar la comuna.

### Mapeo sin IDs (Radios y Checkboxes):

Varios campos booleanos y de opciones múltiples (ej. Especie, Sexo, Tipo de Tenencia) no poseen un atributo id único.

**Regla de inyección:** La selección en el DOM debe hacerse mediante selectores CSS de atributos combinados: document.querySelector('input[name="especie"][value="1"]') (o mapeando el label correspondiente si el value es numérico).

### Despacho de Eventos Obligatorio:

Los formularios gubernamentales suelen tener validaciones atadas a eventos. Modificar la propiedad .value de un input por JavaScript no es suficiente.

**Regla de inyección:** Tras cada inyección, el script debe ejecutar .dispatchEvent(new Event('input', { bubbles: true })) y/o .dispatchEvent(new Event('change', { bubbles: true })) para simular la interacción humana y registrar el estado en el frontend de la página.

## Versiones

Formato `MAYOR.MENOR.PARCHE`: PARCHE para arreglos, MENOR para funciones nuevas y MAYOR para cambios que obligan a reinstalar o cambian la forma de uso. La versión está en `manifest.json` y se muestra en el popup.

### 1.2.0 — 2026-12-06
- La clave de Gemini sale del código y pasa a `config.json`, que se entrega aparte y no se sube al repositorio. **Al actualizar desde 1.1.0 o antes, copia `config.json` en la carpeta.**
- El código queda en el repositorio público https://github.com/Mati934/autoficha. Se actualiza con `actualizar.bat` (git pull) y ↻.
- El popup avisa cuando hay una versión nueva publicada.

### 1.1.0 — 2026-12-06
- Nuevo: **Valores del operativo**. Fija en el popup los datos que son iguales en todas las fichas (región, comuna, técnica por sexo, veterinario, estado de egreso, etc.). Se guardan entre fichas, y se avisa si la ficha dice otra cosa.
- El popup muestra la versión instalada.
- Instrucciones para actualizar sin perder la configuración.
- Carpeta `ejemplos/` para medir la precisión con fichas reales.

### 1.0
- Primera versión: doble lectura con Gemini, validación de evidencia e inyección en PTRAC.
