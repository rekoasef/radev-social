# Decisiones de arquitectura (ADR)

Registro corto de decisiones importantes y su porqué. Formato: contexto, decisión, alternativas, consecuencias. Para cambiar una decisión se escribe un ADR nuevo que la reemplaza o amplía (no se edita la historia, solo el estado).

| # | Decisión | Estado |
|---|---|---|
| 0001 | Todo en una VPS con Docker Compose | reemplazada parcialmente por 0007 |
| 0002 | Postgres como base y como cola (pg-boss) | aceptada |
| 0003 | Better Auth en lugar de NextAuth | aceptada |
| 0004 | Slides con plantillas en código, no con generación de imágenes | aceptada (ampliada por 0008, 0013, 0015 y 0016) |
| 0005 | Generación con Claude Code headless, aislada del repo | ampliada por 0009 (modo liviano: 2026-09-29) y 0029 (búsqueda web en `video.research`) |
| 0006 | Multi-marca desde el día uno | ampliada por 0008 |
| 0007 | Infraestructura de costo cero | aceptada |
| 0008 | Marcas como datos, estilos como presets | aceptada (ampliada por 0015) |
| 0009 | Claude con suscripción + proveedores intercambiables | aceptada |
| 0010 | Solo TikTok en la v1 | aceptada (formato ampliado por 0011) |
| 0011 | 4:5 como formato único de la v1 | aceptada |
| 0012 | Archivos de media en una carpeta, servidos por la web | aceptada |
| 0013 | Ajustes a mano por arrastre, dentro de las plantillas | aceptada |
| 0014 | Cuenta de Oracle en Pay As You Go | aceptada |
| 0015 | Looks por post (preset `studio`) | aceptada (ampliada por 0016) |
| 0016 | Imágenes generadas con IA en portada y cierre | aceptada |
| 0017 | TikTok: borrador en la bandeja como modo definitivo | aceptada |
| 0018 | Métricas de toda la cuenta, no solo de los posts del sistema | aceptada |
| 0019 | SSH con contraseña además de llave, con fail2ban | aceptada |
| 0020 | Sin series recurrentes | aceptada |
| 0021 | Instrucciones por pilar para la IA | aceptada |
| 0022 | Sin página de links: el perfil lleva directo al sitio de la marca | aceptada |
| 0023 | El cierre de los posts puede mandar al sitio web de la marca | aceptada |
| 0024 | Capturas de pantalla en los carruseles generados | aceptada |
| 0025 | Imágenes con FLUX.2 klein 4B y prompt de foto editorial | aceptada |
| 0026 | Composiciones por slide, escenas a sangre e imagen del medio | aceptada |
| 0027 | Voces del video con ElevenLabs (pago) y voz elegida por video | aceptada |
| 0028 | Escenarios del video armados con piezas, a medida de cada historia | reemplazada por 0029 |
| 0029 | Video documental producido por oficinas, en dos formatos | aceptada (ampliada por 0030, 0036 y 0040; el punto 6, por 0035; el punto 2, por 0039) |
| 0030 | Formas de contar los videos (cronología, misterio, contraste, qué pasó después) | aceptada (ampliada por 0031 y 0040) |
| 0031 | «Tu aporte»: la opinión del operador dentro del video | aceptada |
| 0032 | Primero el guion, después las imágenes; una pregunta por video | aceptada |
| 0033 | La voz del operador y los videos largos | aceptada (los largos, en 0034) |
| 0034 | Videos largos, hechos capítulo por capítulo | aceptada |
| 0035 | RAdev Studio corre en el servidor | aceptada |
| 0036 | Recreaciones con IA para una escena | aceptada |
| 0037 | Edición de video con material propio | aceptada |
| 0038 | Control de parecido entre videos del canal | aceptada |
| 0039 | El operador elige el formato del video | aceptada |
| 0040 | Estilos de edición que rotan (color, entrada, zoom, subtítulos y carteles) | aceptada |
| 0041 | Skills por marca, como texto (programadas como «Guías») | aceptada |
| 0042 | Dos espacios en el panel: Carruseles y Estudio | aceptada |
| 0043 | El color del material, en el navegador | aceptada |
| 0044 | Guion para grabar (videos a cámara) | aceptada |
| 0045 | Paquete para publicar una edición | aceptada |
| 0046 | Tramos fijos de la marca | aceptada |
| 0047 | Tipografías combinadas en los videos a cámara | aceptada |
| 0048 | Animaciones de los textos en los videos a cámara | aceptada |
| 0049 | El estilo «Con energía» en los videos a cámara | aceptada |
| 0050 | Más efectos de sonido, en tres juegos | aceptada |
| 0051 | Oficinas en la edición: la IA revisa su corte y lo corrige | aceptada |
| 0052 | Biblioteca de edición: la IA elige el look de cada video a cámara | aceptada |
| 0053 | Claude como editor de los videos a cámara | aceptada |
| 0054 | Formato «Panel»: gráficos arriba y la persona recortada por delante | aceptada |
