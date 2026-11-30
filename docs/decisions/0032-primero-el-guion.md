# ADR 0032 — Primero el guion, después las imágenes; una pregunta por video

- Fecha: 2026-11-30
- Estado: aceptada (pedido del operador)
- Reemplaza el orden de las oficinas 3 y 4 del ADR 0029.

## Contexto

Imágenes corría antes que Guion: buscaba unas 40 fotos del tema en general y el guionista escribía acomodándose a lo que había. Lo que se veía no siempre era lo que se decía. Además, el guion pedía «un dato por escena» y salía un recorrido de datos sueltos del que se aprendía poco (Tutankamón, 2026-11-30).

## Decisión

1. **Orden:** Investigación → Fuentes → **Guion** → **Imágenes** → Verificación.
2. **Guion** escribe solo con el dossier y deja el documento `draft`: cada escena dice qué se tiene que ver (`shot.what`) y con qué buscarlo (`shot.queries`). Controla todo lo que no depende de las imágenes.
3. **Imágenes** busca escena por escena (más las imágenes de los artículos de Wikipedia del caso), la IA elige por texto qué bajar y después, mirando las fotos, cuál va en cada escena y con qué encuadre. Deja la hoja `images` y el guion completo `script`. Los controles de imagen se hacen acá, hasta 3 intentos.
4. **Profundidad:** el guion declara la pregunta que contesta (`question`) y qué se lleva quien mira (`takeaway`), y desarrolla 2 o 3 ideas encadenadas. Ideas de temas e Investigación buscan explicaciones, no solo hechos. La duración no cambia (~2 minutos).
5. Una imagen que ya está en la hoja conserva su `id` cuando el video vuelve atrás, así las que sumó el operador no se pierden.

La aprobación sigue siendo una sola (texto e imágenes juntos, antes de pagar la voz).

## Consecuencias

- La oficina de Imágenes tarda más: más búsquedas y descargas (Commons limita el ritmo) y la IA mira las fotos en cada intento.
- Devolver un video al guion vuelve a elegir las imágenes.
- Si Commons no tiene la foto, se usa la más cercana con un pie que lo diga.
- Migración `0037`: suma `draft` a los documentos permitidos. Los videos ya hechos no cambian. Uno que hubiera quedado en «buscando imágenes» con el orden viejo falla por falta del borrador: hay que descartarlo.
