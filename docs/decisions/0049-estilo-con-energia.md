# ADR 0049 — El estilo «Con energía» en los videos a cámara

- Fecha: 2026-12-23
- Estado: **aceptada** (el operador aprobó el plan el 2026-12-23).

## Contexto
La cámara de un video a cámara (ADR 0037, C4a y C9) cambia de cerca a lejos en cada corte y se acerca en la palabra fuerte. El operador quiere zooms, transiciones y efectos como los de una edición profesional. El ADR 0037 dejaba los «efectos especiales» afuera: esto lo amplía.

## Decisión
- **Un tercer estilo, «Con energía»**, junto a «Con movimiento» y «Sobrio», que quedan igual. Se elige por video.
- **Cuatro efectos, que ubica el código** a partir del corte (`camera/accents.ts`), sin IA ni controles nuevos:
  - golpe de zoom en la palabra fuerte;
  - temblor corto cuando cae una palabra gigante;
  - barrido con desenfoque entre dos partes de la charla;
  - luz cálida al volver de una toma de apoyo.
- **Un tope:** al menos 2 segundos entre dos efectos, y más entre dos iguales (6 para los barridos). Si todo se mueve, nada se destaca. Si dos chocan, gana el más raro.
- No hay efectos bajo una toma, ni en la placa final, ni barridos sobre una palabra gigante. La portada sale siempre limpia.
- Nunca se ve un borde: el cuadro se agranda lo que se corre.

## Alternativas descartadas
- **Ubicarlos a mano o keyframes:** mucho más trabajo por video.
- **Paquetes de efectos o plugins:** de pago, o pesados para el servidor; estos son transformaciones y degradados.
