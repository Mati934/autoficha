# Ejemplos para medir la precisión

Sirve para medir cuánto acierta la extensión y comparar cambios (modelo, prompt, resolución)
con números, no a ojo.

## Qué poner

Por cada ficha, dos archivos con el mismo nombre:

```
ejemplos/
├── 001.pdf          ← la ficha escaneada, tal como se la das a la extensión
├── 001.json         ← lo que REALMENTE dice la ficha (copia plantilla.json y rellénala)
├── 002.pdf
├── 002.json
└── ...
```

- **Cantidad:** 10 a 20 fichas. Mejor variadas: distintas letras, macho y hembra,
  canino y felino, alguna con rechazo o fallecido, alguna mal escaneada o con la coma del peso dudosa.
- **El .json** es la "respuesta correcta". Lo más fácil es copiarlo de lo que Martín terminó
  guardando en PTRAC para esa ficha. Usa exactamente los textos de las opciones del formulario
  (por ejemplo `"Pre escrotal/inguinal"`, `"Finalizado con éxito"`).
  - Si un campo está vacío en la ficha, déjalo `""`.
  - Si ni una persona puede leerlo, pon `"?"`: ese campo no se cuenta.
- **Si puedes, una foto con el celular** de alguna ficha además del escaneo (`001-foto.jpg`),
  para ver si conviene escanear o fotografiar.
- **Una ficha en blanco** (`en_blanco.pdf`) sirve para estudiar el diseño de la hoja.

## Privacidad

Tienen datos reales de personas (RUT, teléfono, dirección). Esta carpeta es solo local:
no la subas a ningún repositorio. Al medir, los PDF se envían a Gemini igual que en el uso normal.
