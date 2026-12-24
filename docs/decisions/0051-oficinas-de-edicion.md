# ADR 0051 — Oficinas en la edición: la IA revisa su corte y lo corrige

- Fecha: 2026-12-23
- Estado: **aprobada** (2026-12-23, por el operador); programada y probada en local el 2026-12-24, sin subir a producción
- Cambia el ADR 0037 en los videos a cámara: el control ya no solo marca dudas, también devuelve el corte.

## Contexto
El operador pidió para sus ediciones lo que ya tienen los documentales: oficinas que se revisan entre sí. Hoy el corte pasa directo de la IA al editor. El código controla lo que puede calcular (palabras, números, largo), pero nadie mira ni mide el resultado.

## Decisión
1. **Edición** arma el corte, como hoy.
2. **Chequeo** (etapa nueva, entre el corte y el editor):
   - **Imagen:** otra pasada de la IA mira cuadros del video ya compuesto (comienzo, cada texto, los cortes, el cierre) y dice qué está mal y en qué segundo.
   - **Sonido:** lo mide el código, porque Claude no escucha: volumen, silencios, música sobre la voz y, con Whisper, si quedó alguna palabra cortada.
3. **Veredicto:** con problemas, vuelve a Edición con el detalle; sin problemas, pasa al editor. **Dos vueltas como mucho**; lo que quede sin resolver llega marcado.
4. **La oficina del operador** es el editor que ya existe, con el informe al lado: corrige a mano o lo devuelve con una nota.

## Reglas
- Solo se chequean solos los cortes que hace la IA. Lo que el operador cambió a mano no se toca.
- Si el chequeo no se puede hacer (límite de Claude, un error), el corte llega igual, con el aviso de que no se chequeó.
- No se exporta el video en cada vuelta: se dibujan cuadros y se arma solo el audio (el servidor tiene 2 núcleos).
- Cada vuelta deja sus documentos y su consumo, para ver qué encontró y qué cambió.
- Exportar y aprobar siguen siendo del operador.

## Alternativas descartadas
- **Repetir hasta que quede perfecto:** la IA siempre puede encontrar algo más; sin tope gasta el límite de Claude y puede empeorar un corte bueno.
- **Exportar entero en cada vuelta:** es lo más fiel, pero lento en el servidor, y casi todos los errores se ven en los cuadros.
