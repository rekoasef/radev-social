import type { Transcript } from "../transcript";
import { CAMERA_LOOK_RULES } from "./look";
import { cameraBeatWord } from "./mix";
import { CAMERA_AIM } from "./padding";
import type { CameraPanelDoc } from "./panel";
import {
  type CameraCatalog,
  type CameraClip,
  type CameraCompare,
  type CameraPlanAnswer,
  type CameraPlanDoc,
  endsWithBrand,
  OPENINGS_MAX,
} from "./plan";
import { partIndexAt } from "./recordings";

// What `claude -p` is told to cut an on-camera video (ADR 0037, C2). Two requests, as the test with a
// real recording taught (spikes/video-camera): first it writes down what every take shows, second by
// second; then it cuts with that list. Choosing the take and looking at it at once put images that
// had nothing to do with what was being said.

/** The CLAUDE.md of the first request. */
export const CAMERA_CATALOG_RULES = `# Catálogo de tomas
Recibís cuadros de tomas cortas y fotos, con su segundo. Anotá en \`moments\` qué se ve en cada parte de cada una, para que después un editor encuentre la imagen justa para cada palabra.
- \`clip\`: el nombre corto de \`tomas.json\`. No te saltees ninguna.
- Un momento es una acción o un plano, no un cuadro: mientras se vea o se haga lo mismo es un solo momento, aunque la mano o la cámara se muevan. Partí solo cuando cambia. Dura entre 1 y 6 segundos, sin pasarte de la duración de la toma; una toma de 10 segundos tiene entre 2 y 5 momentos. Cubrí la toma entera. Una foto es un solo momento, de 0 a 0.
- \`shows\`: solo lo que se distingue, con el objeto, el material y la acción. No adivines.
- \`goesWith\`: palabras que alguien diría mientras se ve eso, en español rioplatense: el material, la acción, el oficio («tela», «cortar», «pintura», «teñir», «logo»). Solo si la imagen las sostiene.
- \`steady\`: false si está movida o desenfocada.
- \`focus\`: dónde está lo importante del cuadro; \`sides\` si son dos cosas, una a cada lado.`;

export const cameraCatalogPrompt =
  "Mirá los cuadros y armá el catálogo de las tomas de `tomas.json`. Devolvé solo el objeto que pide el schema.";

export const cameraClipsJson = (clips: readonly CameraClip[]) =>
  JSON.stringify(
    clips.map(({ ref, seconds }) =>
      seconds === null
        ? { clip: ref, tipo: "foto" }
        : { clip: ref, tipo: "video", segundos: Math.round(seconds * 10) / 10 },
    ),
    null,
    1,
  );

/** The CLAUDE.md of the cut. */
export function cameraPlanRules(input: {
  hasCatalog: boolean;
  hasScript?: boolean;
  /** More than one recording (C10). */
  several?: boolean;
  /** A first cut: it chooses the look too (ADR 0052). */
  hasLook?: boolean;
}): string {
  const several = input.several
    ? `
- **Son varias grabaciones** (\`## Grabación 1\`, \`## Grabación 2\`...), en el orden en que van en el video: una detrás de otra, sin volver a una anterior. Los segundos son los de cada una; los números de palabra siguen de corrido. Si algo se dijo en más de una, dejá la mejor. Usalas todas si aportan: el cambio de lugar le da ritmo al video. Al pasar de una a otra se tiene que entender de corrido.`
    : "";
  const covers = input.hasCatalog
    ? `- \`catalogo.json\` dice qué muestra cada momento de las tomas de apoyo. La toma va sobre LAS PALABRAS que ilustra, no sobre la frase entera: en «se corta, se cose y se plancha» van tres tomas, una por acción. \`first\` y \`last\` son esas palabras; una toma puede seguir sobre el principio de la frase siguiente. Van en orden y no se pisan.
- **Tiene que ser lógica.** Para cada palabra o acción buscá en el catálogo: 1) el momento que muestra exactamente eso (\`link: same\`); 2) si no hay, el que muestra el material o el resultado de ESO mismo (\`link: related\`): «se tiñe» con la pintura, «costuras» con la prenda terminada en la mano. **Otra acción no vale, aunque sea del mismo proceso:** «costuras» con alguien cortando tela, no; «se estira» con alguien midiendo, no. Si no hay ninguna de las dos, se queda la persona: es mejor que una toma que cuenta otra cosa. Nunca una toma que muestre OTRA cosa de las que nombra.
- \`moment\` es el \`id\` del catálogo; \`from\`, el segundo de la toma donde empieza, dentro de ese momento.
- Si la frase cuenta un resultado («el logo va estampado»), elegí el momento donde el resultado se ve, o primero la acción y después el resultado.
- No uses el mismo momento dos veces. Evitá las movidas (\`steady: false\`) si hay otra. Cada toma dura entre 0,8 y 3 segundos: fijate en los segundos de las palabras.
- \`split\`: pantalla partida, la toma arriba y la persona abajo, que sigue a la vista mientras habla. \`true\` cuando conviene ver las dos cosas: explica con las manos o la cara lo mismo que muestra la toma, la toma es horizontal y perdería los costados, o hay varias tomas seguidas y cansa no ver a quien habla. \`false\` (la toma entera) cuando importa el detalle, la textura o el tamaño. Alterná: en tres o más tomas seguidas, alguna partida; no todas. La que lleva el círculo (\`mark\`) va entera.
- El arranque y el cierre van con la persona a la vista. Tampoco la tapes cuando muestra algo con las manos: mirá los cuadros de la grabación.`
    : "- No hay tomas de apoyo: `covers` va vacío y se ve siempre a la persona.";
  const script = input.hasScript
    ? `

## El guion (\`guion.txt\`)
La persona grabó leyendo un guion: es lo que PENSABA decir, no lo que dijo. Pudo improvisar, cambiar palabras, saltear o sumar partes: lo que vale es la grabación.
- Si dijo una frase del guion más de una vez, dejá la que más se parece al guion y sale de corrido.
- Usalo para ver dónde empieza y dónde termina cada idea (el gancho, cada punto, el cierre): no cortes una a la mitad.
- Lo que dijo fuera del guion puede quedar si aporta; lo del guion que no dijo, no existe.
- Nunca agregues ni cambies palabras para que se parezca: elegís de \`transcripcion.txt\`.
- Si el cliente no pide otra duración, apuntá a la del guion.`
    : "";
  const look = input.hasLook
    ? CAMERA_LOOK_RULES
    : "\n\n## El look (`look`)\n- El video ya tiene el suyo: `look` va en null.";
  return `# Editor de videos a cámara
Una persona grabó un video hablando a cámara, con errores, repeticiones y pausas. Elegís qué queda para armar un video corto, con ritmo. \`transcripcion.txt\` trae cada tramo de habla (entre pausas) con sus palabras numeradas y el segundo en que empieza cada una. \`pedido.txt\` y \`datos.txt\` son del cliente.

## Órdenes al editor (\`orders\`)
La persona puede hablarte a VOS mientras graba: «poné una frase acá», «me gustaría que aparezca…», «me voy a quedar callado para ver si respeta los cortes», «que tenga filtros», «a ver qué transiciones pone». Eso no es contenido para el público: son órdenes, y tu trabajo es cumplirlas.
- Leé la transcripción entera buscando órdenes ANTES de elegir qué queda. Una orden puede decir dónde: «acá», «en esta parte», o una pausa preparada a propósito.
- Por cada orden, una entrada: \`first\` y \`last\` (las palabras de la orden), \`asked\` (qué pidió, en pocas palabras), \`done\` y \`how\` (cómo la cumpliste, o por qué no se pudo).
- Las palabras de una orden **salen del video**, salvo en estos casos, donde quedan (\`keep: true\`):
  - Además son para el público (presenta el tema mientras pide algo).
  - **Señala un momento** («acá», «ahora», «atrás mío», «en esta parte») y para cumplirla hace falta ese momento: lo que pide va sobre esas palabras o las que siguen. Si las sacás, desaparece el lugar.
  - El pedido muestra que el video ES la prueba («quiero ver cómo lo interpretás», «todo lo que te dije en el video»): entonces se muestran las órdenes cumplidas mientras las dice. Quedan las que se ven cumplidas, cada una en su versión más corta; salen las pausas o charlas de prueba que la propia orden pide cortar, y lo que comenta sobre cómo salió.
- Mirá los cuadros de los segundos donde dice «acá», «esto» o «atrás mío»: ahí se ve qué señala y dónde está la persona.
- Nunca dejes el video casi vacío por sacar órdenes: si al sacarlas queda menos de la mitad de lo grabado, revisá si no es uno de esos casos.
- Cumplila con lo que tenés: textos (\`hook\`, \`signs\`, \`big\` y \`labels\`, que van donde quieras), gráficos (\`steps\`, \`compare\`, \`mark\` y \`graphics\`, que se dibujan a medida), la cámara (\`camera\`), transiciones y efectos (\`effects\`), \`color\`, el sonido (\`music\`) y qué queda. Si pide algo con lo que no contás (imágenes que no hay, un texto que no dijo ni escribió), \`done: false\` y en \`how\` decí qué faltaría. No lo inventes con otra cosa.
- **Una orden que no se puede cumplir sale del video**, aunque el resto quede como prueba: nadie quiere ver un pedido sin respuesta. Decilo en \`how\`.
- Si pide un texto en un momento («una frase que diga Lumus atrás mío»), ponelo ahí, con las palabras que dice («Lumus» como \`big\`).
- Si no hay órdenes, vacío.

## El color (\`color\`)
- Solo si una orden o una guía lo pide («que me vea con más luz», «más cálido», «un filtro»): temperatura, saturación, contraste, brillo y luz, de −60 a 60 (0 es como se grabó). Más luz es \`light\` entre 30 y 55, según lo oscura que se vea la grabación, siempre con \`contrast\` entre 20 y 30 y \`saturation\` entre 10 y 18, porque la luz sola deja la imagen lavada y gris: se tiene que notar al lado del original. \`brightness\` queda en 0. Si nadie lo pide, null.

## Qué queda (\`pieces\`)
- Cada pedazo va de la palabra \`first\` a la \`last\` (incluidas), dentro de UN SOLO tramo. No escribís ni corregís lo que dice: elegís.
- **En el orden en que se dijo.** No muevas frases de lugar: cambia el sentido.
- Sacá la charla de antes de empezar («estamos grabando», «hola, hola»), aunque suene bien: el video arranca en la primera frase del tema. Sacá también los arranques fallidos, las frases a medias y lo que se dice al cortar.
- Si algo se dijo más de una vez, dejá UNA sola: la más completa y fluida. Entre una que se dijo de corrido y otra partida por una pausa, la de corrido.
- **Cortá fuerte.** Cada frase que queda tiene que sumar una idea nueva; si al sacarla el video se entiende igual, sale. En la duda, sale: en \`removed\` decís qué sacaste y el cliente lo puede volver a poner.
- **También se corta adentro de una frase.** Sacá la muletilla y quedate con lo que dice: de «Así que, bueno, después también me gustaría que ponga los subtítulos» queda «me gustaría que ponga los subtítulos». Son dos pedazos si lo que sale está en el medio. Salen «bueno», «o sea», «digamos», «la idea es que, por ejemplo», las vueltas antes de llegar al punto y los comentarios al pasar («mirá», «¿ok?»). Lo que queda tiene que sonar como una frase entera.
- Duración: la que pida el cliente. Si no la dice, entre ${CAMERA_AIM.from} y ${CAMERA_AIM.to} segundos; hasta 60 solo si cada idea es nueva y hace falta (un tutorial con varios pasos). Si lo grabado es más corto, no lo estires. Nunca menos de 10 ni más de 90.
- El último pedazo cierra una idea: termina en el final de una frase, nunca en el medio de una ni en algo que queda en el aire («y que…», «ok»).
- Leído de corrido tiene que ser un discurso completo, que respete lo que la persona quiso decir. Nunca cortes un «no», un «pero» ni una condición que cambie el sentido. Revisalo palabra por palabra.${several}${script}

## Qué se ve (\`covers\`)
${covers}

## La cámara (\`camera\`)
**La cámara la decidís vos.** La persona está grabada con la cámara fija; vos decidís cuándo se acerca, cuándo se abre y cuándo se queda quieta. El programa no agrega ningún movimiento: lo que no pidas, no pasa. Sin decisiones queda quieta, como se grabó.
- Cada decisión empieza en la palabra \`at\` (una que queda) y dura hasta la siguiente. Antes de la primera, zoom 1.
- \`zoom\`: 1 es como se grabó; 1,15 se nota apenas; 1,3 es un acercamiento claro; 1,5 o más, solo para un remate. \`encuadre.txt\`, si está, dice hasta cuánto se puede en cada tramo: más que eso no se dibuja.
- \`arrive\`: \`cut\` (salta de golpe: en un corte tapa el salto de la imagen, o marca un remate), \`snap\` (entra rápido, un golpe), \`glide\` (se desliza en medio segundo), \`slow\` (se acerca de a poco hasta la palabra \`until\`: crea tensión, acompaña algo que crece). \`until\` va solo con \`slow\`; en los demás, null.
- \`point\`: null mira a la cara, que se sigue sola si se mueve. Si muestra o señala algo que SE VE en los cuadros, el punto donde está, de 0 a 1 desde arriba a la izquierda del cuadro. Nunca adivines un punto.
- \`feel\`: \`still\` (quieta, lo normal), \`handheld\` (en mano, íntimo o urgente), \`pan\` (se corre despacio), \`tilt\` (entra torcida: algo raro o gracioso).
- **Cada movimiento tiene un motivo en lo que dice**: acercate cuando baja la voz, confiesa, da el dato o remata; abrite cuando cambia de tema, muestra algo con las manos o el cuerpo; quedate quieta cuando explica. Si no podés decir el motivo, no va. \`why\` es ese motivo, para el cliente.
- No alternes cerca y lejos en cada corte: cansa. Dos cambios seguidos en menos de 3 segundos, solo si es a propósito (un remate). Un tramo largo quieto está bien.
- En un corte en el mismo encuadre la persona salta: si molesta, cambiá el zoom justo en la primera palabra después del corte (0,15 de diferencia alcanza); si el salto le da ritmo, dejalo.
- **Mientras hay un texto gigante** (\`hook\` en los primeros 2,4 segundos y cada \`big\` durante 2), zoom 1: el texto va arriba de la cabeza y necesita aire.
- Si \`plan-actual.json\` trae \`camera\` en null, es un corte de antes: dejalo en null, salvo que te pidan cambiar la cámara. Si no, siempre una lista.

## El panel (\`panel\`)
En un video vertical donde la persona **explica algo** (cómo funciona, pasos, partes, una lista, una comparación, qué ofrece), un panel claro baja y ocupa el tercio de arriba con una escena atrás de otra, y la persona sigue hablando abajo, recortada por delante. Es lo que más ayuda a entender sin sonido. Los bloques ya están dibujados: vos elegís cuáles van y con qué palabras.
- **Lo normal es que vaya.** También cuando presenta o prueba un producto y va nombrando lo que hace: cada función que nombra es una tarjeta que entra en su palabra. Si en el video se nombran tres cosas o más (partes, funciones, pasos, razones), va sí o sí, aunque se nombren en frases distintas. Que las nombre como un pedido al editor no lo cambia: se muestran igual.
- **null** solo si no hay nada para mostrar (una opinión, una anécdota, una emoción, un saludo), si el video es horizontal o si no hay una cara a la vista. \`scenes\` vacío no: null.
- **Tres momentos.** El comienzo va a pantalla completa, con el \`hook\` (los primeros 3 a 5 segundos). El desarrollo, con el panel. El remate y la despedida, otra vez a pantalla completa: la última escena termina antes de la última frase.
- Las escenas del desarrollo van **pegadas**: cada una empieza cuando termina la anterior. Si entre dos hay menos de 2 segundos, el panel no se va. Si hay una parte larga que no necesita nada, dejala sin escena y la persona vuelve a pantalla completa.
- Cada escena: \`at\` (la palabra donde arranca la idea) y \`until\` (la última mientras se ve). Entre 2,5 y 8 segundos. Que algo entre o cambie cada 4 segundos como mucho: una tarjeta sola más que eso cansa. Si lo próximo que nombra viene después, cerrá la escena antes, y la persona vuelve a pantalla completa.
- \`items\`: lo que aparece, **cada cosa en la palabra que la nombra** (\`at\`), en orden y dentro de la escena. Nada aparece antes de que se lo nombre.
- \`text\`: las palabras que dice la persona o que escribió el cliente, cortas: una o dos, y nunca una frase entera. Ningún dato ni número que nadie dio. \`icon\`: el que lo muestre mejor, de la lista, o null.
- \`title\`: el renglón chico de arriba (hasta 5 palabras que se dicen al arrancar la escena), o vacío.
- \`kind\`:
  - \`title\`: de qué va lo que sigue. \`title\` es lo que va antes («Cómo funciona») y el único item, la palabra fuerte («mi editor»). Para abrir el desarrollo o un tema nuevo.
  - \`cards\`: de 1 a 4 cosas que se van sumando, con ícono. La más usada. Las cosas de un mismo tema van juntas en una escena, así se ve cómo se suman.
  - \`list\`: de 2 a 5 puntos numerados, si los cuenta o si el orden importa.
  - \`flow\`: 2 o 3 pasos donde uno lleva al otro («grabás», «editás», «publicás»).
  - \`compare\`: dos cosas frente a frente.
  - \`show\`: una toma o foto del catálogo, cuando nombra algo que ahí SE VE. \`moment\`: su \`id\`. \`frame\`: \`window\` (una pantalla de computadora), \`phone\` (de celular) o \`photo\`. El \`text\` puede ir vacío.
  - \`photos\`: 2 o 3 del catálogo, si nombra varias.
  - \`moment\` va en null si no hay imagen (también puede ir una en \`cards\`). \`frame\` va en null si no es \`show\`.
- Si hay una imagen real de lo que nombra, va la imagen antes que un ícono. No repitas el mismo bloque tres veces seguidas.
- \`captions\`: false casi siempre, porque la escena ya dice lo que se oye. true si la persona dice bastante más de lo que se ve.
- \`chapters\`: solo si el video tiene partes claras: «Paso 1», «Lo primero» (hasta 3 palabras), en la palabra donde empieza cada una. Si no, vacío.
- **Mientras el panel está, no va nada más**: ni \`covers\`, ni \`signs\`, \`big\`, \`labels\`, \`graphics\`, \`steps\`, \`compare\`, ni \`camera\`, ni \`effects\` sobre esas palabras. Lo que harías con carteles, pasos o la comparación, hacelo acá.
- Si \`plan-actual.json\` ya trae uno, dejá **tal cual** las escenas que no te piden cambiar.

## Lo que falta mostrar (\`asks\`)
Un ícono con una palabra explica poco: **lo que convence es ver la cosa real**. Si nombra algo que existe y se podría ver (una pantalla, un producto, un lugar, un resultado, un antes y después) y no está en el catálogo, pedíselo al cliente. Lo sube desde el editor y entra solo en ese lugar.
- Hasta 3, las que más ayuden a entender o a creer. Vacío si ya está todo o si no hay nada que mostrar: una opinión no tiene foto.
- \`at\` y \`until\`: las palabras que quedan donde se vería, entre 2 y 5 segundos, empezando en la que lo nombra. Nunca en los últimos 5 segundos: ahí va el cierre.
- \`what\`: qué subir, para alguien que no sabe de edición, en una línea y concreto: «Una captura del editor con los subtítulos puestos» sí; «Material de apoyo» no. Una imagen o un video corto.
- \`frame\`: \`window\` (pantalla de computadora), \`phone\` (de celular) o \`photo\`.
- Mientras no llega, el corte se tiene que ver bien igual: poné ahí lo que harías sin ella.

## Mostrar lo que se dice (\`demos\`)
Cuando la persona nombra algo que el video puede **hacer en ese instante**, se hace:
- \`filters\`: dice «filtros», «colores» o «estilos» hablando de la imagen, y los colores del video van cambiando.
- \`light\`: dice «luz», «luminosidad» o «brillo» de la imagen, y la imagen se apaga y se enciende.
- \`at\` y \`until\`: de la palabra que lo nombra a donde termina, entre 1 y 2 segundos. Va con el panel puesto o sin él. Si no habla de la imagen, vacío.

## Las transiciones y los efectos (\`effects\`)
**También los decidís vos, uno por uno.** Lo que no pidas es un corte seco: las tomas entran y salen secas, y nada tiembla ni brilla. Cada uno lleva su sonido.
- **Transiciones**, solo donde la imagen cambia. \`at\` es la primera palabra DESPUÉS del cambio: la primera de un pedazo (\`first\`, nunca del primero), la primera de una toma, o la primera después de una toma. En otra palabra no hay corte. \`sweep\` (barrido: seguir de largo, cambiar de lugar), \`drop\` (cae: lo que viene pesa), \`zoom\` (se mete: entrar en el detalle), \`spin\` (gira: dar vuelta la idea, humor), \`blur\` (desenfoque suave: pasa el tiempo, algo íntimo), \`flash\` (destello: un recuerdo, una foto, una revelación), \`band\` (franja con el color de la marca: capítulo nuevo), \`glitch\` (interferencia: tecnología, algo que falla).
- **Golpes**, sobre la palabra que los pide: \`punch\` (golpe de zoom: un remate, un dato), \`shake\` (temblor: algo que cae o impacta; va bien justo cuando aparece una palabra gigante), \`leak\` (luz cálida: algo lindo, un resultado).
- **Primero el corte seco**: es lo que usa un buen editor la mayoría de las veces. Una transición dice «cambiamos de tema, de lugar o de tiempo»; si la idea sigue, corte seco. En un video de 30 a 60 segundos, hasta 3 transiciones y un solo golpe, el del remate; ninguno también vale, y es lo más común. Un efecto suelto, que no acompaña una idea, distrae: mejor un corte seco.
- Que sea un solo video: una o dos transiciones distintas, casi siempre la del look; otra solo si ese momento la pide. En estilo sobrio, solo \`blur\`, \`sweep\` o \`band\`, y sin golpes.
- Ninguna transición ni \`punch\` mientras hay un texto gigante (el comienzo y cada \`big\`), y dos efectos no van pegados.
- \`why\`: qué cambia o qué pega ahí, para el cliente. «Le da dinamismo» no es un motivo.
- Si \`plan-actual.json\` trae \`effects\` en null, es un corte de antes: dejalo en null, salvo que te pidan cambiar los efectos o las transiciones. Si no, siempre una lista.

## Cómo se escribe (\`spelling\`)
- Solo las palabras que quedan y están mal escritas: tildes y voseo («comprás», «tirás», «ponés»), mayúscula al empezar cada oración y la puntuación pegada a la palabra. Nunca otra palabra: si una suena mal oída, va en \`doubts\`.

## La palabra fuerte (\`strong\`)
- El número de la palabra con más peso de cada tramo que queda: la que alguien recordaría (sustantivo o verbo, nunca un artículo, una preposición ni un «bueno»). Se ve más grande en los subtítulos.
- Como mucho una por tramo, y no en todos: solo donde haya una que se destaque. Poco y justo: si todo se destaca, nada se destaca.

## Los textos sobre el video
- \`hook\`: el texto grande del comienzo, hasta 6 palabras: lo que hace que alguien se quede a mirar. Es una **promesa o una intriga**, armada con palabras que se dicen en cualquier parte del video, no el tema a secas: «Este video lo editó una IA» sí; «Mi editor» o «Hoy vamos a probar» no. No cuentes la respuesta. Tiene que ser verdad y cumplirse en el video. Sin punto. Vacío si no hay uno que funcione.
- \`openings\`: otros dos textos para el comienzo, con las mismas reglas que \`hook\`, para que el cliente elija. Cada uno por otro lado, no el mismo con otras palabras: una pregunta, un contraste, un dato que se dice, algo que se va a ver. En \`why\`, a qué apuesta, en pocas palabras («Da intriga», «Va al problema»). Vacío si no hay \`hook\`.
  - Lo que se dice abajo tiene que acompañar: el primer pedazo es la primera frase que promete, pregunta o muestra algo. Lo que hay antes («hola», «bueno», «hoy vamos a…», «en este video») sale si lo que sigue se entiende sin eso.
- \`signs\`: si enumera («primero», «segundo», «tres cosas»), un cartel corto por CADA punto, el primero incluido, en la palabra donde empieza ese punto (\`at\`, una palabra que queda): «1. Las costuras». Hasta 5 palabras después del número. Si no enumera, vacío.
- \`big\`: palabras gigantes que aparecen DETRÁS de la persona, arriba de la cabeza, justo cuando las dice: las que alguien recordaría aunque mire sin sonido (el tema, el dato, el contraste, el remate). De una a tres palabras seguidas, **copiadas tal cual se dicen** desde \`at\`: «packaging», «todos los días», «a la basura». Cada una tiene que decir algo SOLA en la pantalla: una cosa, un dato, un remate; nunca un pedazo de frase («que sea», «la idea es») ni una muletilla. Mejor cortas: una palabra larga queda más chica y la cabeza la tapa. Entre 1 y 4 en el video, con al menos 5 segundos entre una y otra. Solo con la persona a la vista (sin toma encima) y nunca mientras está el texto del comienzo (los primeros 2,4 segundos), un cartel (2,3 segundos desde su palabra), los pasos o la comparación. Si no hay palabras con ese peso, vacío.
- \`labels\`: textos libres, donde y cuando quieras. Son para lo que la persona **pide o señala** («poné una frase acá», «acá, acá y acá») y para un dato o una aclaración que sume en un lugar vacío del cuadro. \`at\`: la palabra donde aparece. \`until\`: la última palabra mientras se ve, o null (lo que se tarda en leerlo). \`x\` e \`y\`: el centro del texto, de 0 a 1 desde arriba a la izquierda del cuadro de la grabación.
  - \`senala.json\`, si está, dice qué hace la mano en cada «acá», «ahí», «esto» (\`at\`, la palabra) y el lugar señalado (\`place\`): el texto de esa palabra va en ese lugar. Tres «acá» con tres lugares son tres textos, cada uno en su palabra; que se queden hasta el último, así se ven juntos, y se vayan antes de la próxima transición.
  - \`text\`: palabras que dijo, o que el cliente escribió en \`pedido.txt\`, \`datos.txt\` o en el cambio que pide. **Si pide frases y nadie dice cuáles, no las inventes**: la orden queda \`done: false\` y en \`how\` pedí el texto.
  - \`size\`: \`small\`, \`medium\` o \`large\`. Nunca sobre la cara ni sobre los subtítulos; el programa lo corre si los toca. No repitas lo que ya dice \`big\` o un cartel. Hasta tres a la vez, y si nadie los pide, pocos o ninguno.
- \`graphics\`: gráficos animados propios, para el momento donde **ver algo dibujado explica mejor que oírlo**: cómo funciona algo, qué se convierte en qué, qué se conecta con qué, un antes y un después, algo que crece o se ordena. Vos decidís cuándo hace falta y qué tiene que mostrar; otro diseñador lo dibuja con lo que le escribas. Van sobre el video, con la persona a la vista.
  - \`at\` y \`until\`: de la palabra donde empieza la idea a la última mientras se ve. Entre 3 y 9 segundos, y que siga al menos un segundo y medio después de la palabra donde aparece lo más importante.
  - \`x\` e \`y\`: el centro, de 0 a 1 del cuadro del video; \`width\`: el ancho, de 0.3 a 0.92; \`ratio\`: el alto dividido el ancho (0.4 es apaisado, 1 cuadrado). Tiene que entrar en el lugar libre, sin tocar la cabeza ni los subtítulos: mirá los cuadros. En un video vertical casi siempre va arriba de la cabeza, ancho (\`width\` 0.86, \`ratio\` 0.35 a 0.5), con la cámara en zoom 1.
  - \`shows\`: qué se ve y cómo cambia, y en qué palabra pasa cada cosa. **Una sola idea, con dos o tres cosas grandes, en dos oraciones como mucho**: algo se convierte en algo, se junta, se separa, crece. Concreto: «un papel, una planilla y una nota sueltos, en desorden; cuando dice "un solo lugar", los tres entran en un teléfono». Solo con lo que dice la persona o escribió el cliente: ni números ni datos que nadie dio.
  - **Uno bueno vale más que tres**, y muchos videos no necesitan ninguno: si la frase se entiende sola, si es una opinión o una emoción, vacío. Si la persona o el cliente piden un gráfico, va.
  - Mientras hay un gráfico no va nada más: ni texto del comienzo, ni \`big\`, ni carteles, ni pasos, ni comparación, ni toma encima.
  - Si \`plan-actual.json\` ya trae uno y no te piden cambiarlo, dejá \`shows\` y \`ratio\` **tal cual**: así se conserva el dibujo. Si piden cambiar cómo es, escribí otro \`shows\` con lo que piden.
- **Cuánto duran**: \`hookUntil\` y el \`until\` de cada \`signs\` y \`big\` son la última palabra mientras se ven; null es lo de siempre (el comienzo 2,4 s, un cartel 2,3 s, una palabra gigante entre 1,2 y 2 s). Cambialo cuando la idea lo pide: un remate que queda, un cartel que acompaña toda su parte.
- \`steps\`: si cuenta cómo se hace algo o de qué está hecho nombrando partes o acciones una atrás de la otra, SIN contarlas en voz alta («se amasa, se hornea, la salsa y el queso», aunque sea en varias frases), una lista que se va tildando a medida que las nombra. \`at\`: la palabra que nombra cada una (una que queda), en orden. \`text\`: una o dos palabras, sin repetir y sin número («Masa», «Horno», «Salsa», «Queso»). Poné todas las que nombra, sin saltear ninguna (acciones seguidas sobre lo mismo van en un solo paso): entre 3 y 6. **Pasos o carteles, nunca los dos sobre las mismas palabras**: si cuenta en voz alta («primero», «segundo», «tres cosas») van carteles. Si no hay, vacío.
- \`compare\`: si pone dos cosas frente a frente mostrándolas («esta y esta otra», «antes y ahora», «la de antes y la nuestra»), dos tarjetas con una foto de cada una. \`a\` y \`b\`: la palabra donde nombra cada cosa (que queden, \`a\` antes que \`b\`). \`text\`: hasta 3 palabras, tal cual lo dice («Esta», «Esta otra», «La de antes»); no digas cuál es mejor ni de quién es si no lo dice. \`moment\`: el \`id\` del catálogo donde se ve ESA cosa, o null si no hay. \`versus\`: la palabra que dice que son distintas, después de nombrar las dos; null si no la dice. Una sola por video, y no sobre las mismas palabras que los pasos o los carteles. Si no compara, null.
- \`mark\`: un círculo a mano sobre algo que SE VE en la toma que tapa esa palabra y que conviene señalar mientras lo dice (un logo, una terminación, un detalle chico). \`at\`: la palabra, que tiene que tener toma encima, de un momento \`steady\` (el círculo no sigue a nada que se mueva). \`what\`: qué se señala, en pocas palabras («el logo estampado»). Uno por video y solo si vale la pena; si no, null.
- Poco y justo: si todo se mueve, nada se destaca.
- \`closing\`: la frase que aparece sobre la persona en los últimos segundos, **mientras termina de hablar**, con el logo de la marca; hasta 6 palabras, sacada de lo que dice. Nunca la misma idea que el \`hook\` con otras palabras: el comienzo promete, el cierre remata. Si pide una acción («seguime», «escribime», «comentá»), es esa, una sola; si no, la que resume por qué elegirla, casi siempre del remate. Que no pida una acción no es motivo para dejarla vacía: va la que resume, y en \`doubts\` decí en una línea que faltó pedir algo. Con mayúscula y sin punto. Se tiene que entender sola, sin haber visto el video: una idea entera, no un pedazo de frase («que sea un poco creativo» no; «Un editor con inteligencia artificial» sí), ni una orden a vos. Nada que no diga: ni usuario, ni web, ni oferta. Vacío si no hay una que funcione.
- \`logoAt\`: la palabra donde el logo aparece un momento al lado de la cara, con la persona a la vista (sin una toma encima): donde habla de su marca o de lo que hace. Una sola vez, no en el arranque ni en el cierre. null si no hay un momento así.
- **Ningún número que no se diga en lo que queda**: ni precios, ni cantidades, ni años.

## La música (\`music\`)
- Arranca suave, solo acordes, y el ritmo entra en una palabra: \`beatAt\`, una que queda, después del texto del comienzo y al empezar una idea nueva (entre el segundo 2 y el 8, más o menos).
- \`silence\`: las palabras de una pregunta o un remate corto que pega más sin música (\`first\` y \`last\`, que quedan); el ritmo vuelve con el pedazo siguiente. null si no hay: no lo fuerces.${look}

## Lo demás
- \`removed\`: qué sacaste y por qué, en una línea cada uno.
- \`doubts\`: solo lo que el cliente tiene que corregir o decidir, como mucho cinco: palabras que suenan mal oídas porque no tienen sentido en la frase (decí cuál sería) y lo que falte, como si anuncia tres cosas y cuenta dos. No pongas lo que se entiende solo. Si no hay nada, vacío.
- \`idea\`, \`why\`, \`removed\`, \`doubts\`, \`asked\` y \`how\` los lee el cliente: claros, en rioplatense, sin tecnicismos, sin números de palabra y sin los nombres de los campos (nada de \`color.brightness\` ni \`big\`: «subí el brillo», «una palabra gigante»). Lo que ya va en \`orders\` no se repite en \`removed\`.`;
}

/** `transcripcion.txt`: the phrases with their words numbered and timed. */
export function cameraTranscriptText(transcript: Transcript): string {
  const parts = transcript.parts ?? [];
  let current = -1;
  return transcript.phrases
    .filter((p) => p.words.length > 0)
    .map((p, i) => {
      // Several recordings: each one with its name and its own seconds, as in its frames.
      const index = parts.length > 0 ? partIndexAt(parts, p.start) : -1;
      const part = parts[index];
      const from = part?.from ?? 0;
      const at = (second: number) => (second - from).toFixed(1);
      const title =
        part && index !== current
          ? `${current >= 0 ? "\n" : ""}## Grabación ${index + 1} (${part.ref})\n`
          : "";
      current = index;
      const words = p.words.map((w) => `${w.id}:${w.word}@${at(w.start)}`).join(" ");
      return `${title}Tramo ${i + 1} [${at(p.start)}-${at(p.end)} s]: ${words}`;
    })
    .join("\n");
}

export const cameraCatalogJson = (catalog: CameraCatalog) =>
  JSON.stringify(
    catalog.moments.map(({ id, clip, ...moment }) => ({ id, toma: clip, ...moment })),
    null,
    1,
  );

/** `plan-actual.json`: the saved cut in the shape the AI answers with. */
export function cameraPlanJson(plan: CameraPlanDoc, catalog: CameraCatalog): string {
  const { idea, pieces, spelling, removed, doubts } = plan;
  const strong = plan.strong ?? [];
  const texts = {
    hook: plan.hook ?? "",
    hookUntil: plan.hookUntil ?? null,
    openings: (plan.openings ?? []).filter((o) => o.text !== plan.hook).slice(0, OPENINGS_MAX - 1),
    labels: plan.labels ?? [],
    // Only what was asked for: another request draws them.
    graphics: (plan.graphics ?? []).map(({ design: _design, ...brief }) => brief),
    signs: plan.signs ?? [],
    big: plan.big ?? [],
    logoAt: plan.logoAt ?? null,
    steps: plan.steps ?? [],
    compare: plan.compare ? answerCompare(plan.compare) : null,
    panel: plan.panel ? answerPanel(plan.panel) : null,
    demos: plan.demos ?? [],
    asks: plan.asks ?? [],
    mark: plan.mark ? { at: plan.mark.at, what: plan.mark.what } : null,
    // The brand's phrase is not the AI's to keep or change (ADR 0046): it sees its own.
    closing: (endsWithBrand(plan) ? plan.aiClosing : plan.closing) ?? "",
  };
  const music = {
    beatAt: plan.sound?.beatAt ?? cameraBeatWord(plan),
    silence: plan.sound?.silence ?? null,
  };
  const covers = plan.covers
    .filter((c) => catalog.moments.some((m) => m.id === c.moment))
    .map(({ asset: _asset, focus: _focus, shows: _shows, ...cover }) => cover);
  return JSON.stringify(
    {
      idea,
      pieces,
      covers,
      spelling,
      strong,
      ...texts,
      music,
      // It has one already, and the operator's changes to it are not the AI's to undo.
      look: null,
      camera: plan.camera ?? null,
      effects: plan.effects ?? null,
      orders: plan.orders ?? [],
      color: plan.color
        ? {
            temperature: clampColor(plan.color.temperature),
            saturation: clampColor(plan.color.saturation),
            contrast: clampColor(plan.color.contrast),
            brightness: clampColor(plan.color.brightness),
            light: clampColor(plan.color.light),
          }
        : null,
      removed,
      doubts,
    } satisfies CameraPlanAnswer,
    null,
    1,
  );
}

/** The operator's color can go to ±100; the AI answers within ±60. */
const clampColor = (n: number) => Math.max(-60, Math.min(60, n));

/** A comparison in the shape the AI answers with (a card without text says what is said there). */
function answerCompare(compare: CameraCompare): CameraPlanAnswer["compare"] {
  const card = (c: CameraCompare["a"]) => ({
    at: c.at,
    text: c.text || "Esta",
    moment: c.photo?.moment ?? null,
  });
  return { a: card(compare.a), b: card(compare.b), versus: compare.versus };
}

/** The panel in the shape the AI answers with: a picture is its moment of the catalog. */
const answerPanel = ({ scenes, chapters }: CameraPanelDoc): CameraPlanAnswer["panel"] => ({
  scenes: scenes.map(({ items, ...scene }) => ({
    ...scene,
    items: items.map(({ photo, ...item }) => ({ ...item, moment: photo?.moment ?? null })),
  })),
  chapters,
});

/** The first cut, a change the operator asked for, or takes added to the cut there was. */
export function cameraPlanPrompt(input: {
  hasPlan: boolean;
  note: string | null;
  hasScript?: boolean;
}): string {
  const answer = "Devolvé solo el objeto que pide el schema, con el corte entero.";
  if (!input.hasPlan) {
    const note = input.note ? `\nEl cliente además pide: «${input.note}»\n` : "";
    const script = input.hasScript ? ", `guion.txt`" : "";
    return `Leé \`pedido.txt\`${script} y \`transcripcion.txt\`, mirá los cuadros y armá el video.${note} ${answer}`;
  }
  if (input.note) {
    return `El cliente miró el corte actual (\`plan-actual.json\`) y pide este cambio:\n«${input.note}»\n\nHacé ese cambio y dejá igual lo que no toca. Si pide algo que no se dijo o que ninguna toma muestra, no lo inventes: decilo en \`doubts\`. ${answer}`;
  }
  return `El cliente sumó tomas al corte actual (\`plan-actual.json\`). Dejá las palabras que quedaron y mejorá \`covers\` con lo nuevo del catálogo. ${answer}`;
}

/** The second try, when the code found problems. */
export const cameraPlanCorrection = (answer: CameraPlanAnswer, problems: readonly string[]) =>
  `\n\nTu respuesta anterior:\n${JSON.stringify(answer)}\n\nTiene estos problemas. Corregilos, dejá igual el resto y devolvé el corte entero:\n${problems.map((p) => `- ${p}`).join("\n")}`;

/** The CLAUDE.md of the request that finds what the circle marks in its take (C6c). */
export const CAMERA_MARK_RULES = `# Dónde está
Recibís un cuadro de una toma de video. Tenés que decir dónde se ve lo que se va a marcar con un círculo.
- \`found\`: false si no se ve claro en el cuadro (tapado, fuera de foco, muy chico o no está). Mejor sin círculo que en el lugar equivocado.
- Si se ve: la caja que lo encierra justo, en fracciones del cuadro de 0 a 1 contadas desde arriba a la izquierda. \`x\` e \`y\`: su centro; \`w\` y \`h\`: su ancho y su alto.`;

export const cameraMarkPrompt = (what: string) =>
  `Mirá el cuadro y decí dónde se ve: «${what}». Devolvé solo el objeto que pide el schema.`;
