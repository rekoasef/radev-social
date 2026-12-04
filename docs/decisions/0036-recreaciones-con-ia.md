# ADR 0036 — Recreaciones con IA para una escena

- Fecha: 2026-12-04
- Estado: aceptada (pedido del operador; plan y reglas aprobados el 2026-12-03)
- Amplía el ADR 0029 (las imágenes salen de Wikimedia Commons).

## Contexto

Las imágenes del video salen de Commons (ADR 0029): fotos, documentos y lugares reales, con licencia libre. A veces la narración habla de algo que ninguna imagen muestra («un cuchillo con sangre en el suelo», «la bodega del barco a oscuras») y la escena termina con una imagen que no es lo que se dice, con un pie que lo aclara.

El operador puede crear esa imagen a mano en ChatGPT (su suscripción, sin costo extra), pero necesita un buen prompt y una forma de ponerla en la escena.

## Decisión

1. **El escritorio del guion da, en cada escena, un prompt para recrearla** y deja **subir la imagen** que el operador hizo con ese prompt. Al subirla queda puesta en esa escena. Solo en el escritorio del guion (antes de pagar voz y render); en el escritorio del video, más adelante.
2. **El prompt lo arma una plantilla en código** (`recreationPrompt` en `packages/video`): costo cero, sin pedirle nada a Claude. ChatGPT interpreta la narración. Lleva:
   - el tema del video y el resumen del dossier, **solo para la época y el lugar** (el dossier no tiene campos propios de época ni de lugar);
   - la narración de la escena y, como contexto, la de la anterior y la siguiente;
   - el estilo: foto documental de archivo, de época, horizontal 3:2, **lo importante al centro** (así sirve recortada en 9:16 y entera en 16:9), sin texto, sin letras, sin logos ni marcas de agua.
3. **Nunca la cara de una persona real.** El prompt pide objetos, lugares y ambientes; si aparecen personas, de espaldas, lejos o en sombra, sin rasgos reconocibles. Mostrar la cara de alguien real sería un deepfake.
4. **Nada nuevo.** El prompt pide mostrar solo lo que dice la narración: sin detalles, personas ni hechos que no estén ahí.
5. **Siempre se dice que es una recreación:**
   - en pantalla, el crédito de la escena dice **«Recreación con IA»**, en el mismo lugar que el de Commons;
   - la descripción del video lo aclara y la lista de imágenes de Commons no la incluye;
   - la descarga recuerda tildar en YouTube **«contenido alterado o sintético»**.
6. **Cómo se guarda:** la web solo guarda el archivo subido en `media/videos/<id>/` y encola un trabajo (regla 5, como el audio de «Tu voz», ADR 0033). El `video-worker` la achica y la suma al documento `images` como una candidata más con la marca `recreation: true` (nueva versión del documento, `origin: "operator"`), igual que «Sumar una imagen de Commons» (`video.pin`). Formatos: JPG, PNG o WebP.

## Consecuencias

- Una escena puede mostrar lo que se narra aunque no exista una foto, sin gastar tokens ni dinero.
- Es trabajo manual del operador (abrir ChatGPT, pegar, bajar, subir): es a propósito, una o dos escenas por video.
- La Verificación corre antes del escritorio del guion: no mira las recreaciones. Las mira el operador al subirlas.
- El canal suma contenido sintético: YouTube lo exige declarado. La etiqueta en pantalla y la descripción lo hacen visible también para quien mira.

## Alternativas descartadas

- **Que Claude escriba el prompt:** gasta tokens y no mejora mucho; ChatGPT ya interpreta la narración.
- **Generar la imagen desde el sistema** (una API de imágenes): es un servicio pago (regla 13).
- **Personas reales recreadas:** deepfake; queda fuera.
