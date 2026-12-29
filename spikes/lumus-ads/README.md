# Avisos de Lumus (muestras)

Videos verticales de 24 s hechos con Remotion: pantallas reales de la app, motion graphics, voz de ElevenLabs (Carlos Pro, 1,12) y música y efectos generados por código. Son pruebas previas a sumarlos al sistema; el operador aprobó el estilo el 2026-11-30.

| Video | Archivo | Texto para publicar |
|---|---|---|
| General | `src/Aviso.tsx` | `publicar/aviso.txt` |
| Presupuestos | `src/Presupuestos.tsx` | `publicar/presupuestos.txt` |

`src/kit.tsx` tiene las escenas comunes (fondo, subtítulos, celular, cierre); hoy lo usa Presupuestos.

## Anuncios pagos

`src/placement.tsx` acomoda el mismo video para Reels (zonas que Meta tapa) y para el feed 4:5. Los enlaces con UTM están en `publicar/anuncios.txt`: Lumus guarda de qué anuncio vino cada registro. **Sin píxel de Meta**, por decisión del dueño del 2026-11-04 (`src/lib/analytics/attribution.ts` en el repo de Lumus).

## Rehacer

```
pnpm setup                 # tipografías, orbe y música (Python con numpy)
pnpm render [aviso|presupuestos]            # out/<nombre>.mp4 y publicar/<nombre>-portada.png
pnpm render aviso-reels                     # para anuncios: -reels (9:16) o -feed (4:5); sin nombre, las seis
pnpm render aviso --stills 2 9.5            # cuadros sueltos para revisar
```

La voz (`public/voice*.mp3`) no está en git: copiala desde la máquina que la tiene, o rehacela con `pnpm voice <aviso|presupuestos>` (gasta créditos y cambia los tiempos, que hay que volver a ajustar en las escenas).

## Capturas

Salen de Lumus corriendo en local, nunca de producción. En el repo de Lumus: `supabase start`, datos con `scripts/seed-local.mjs` y `npm run dev -- -p 3100` con `ANTHROPIC_API_KEY`, `MERCADOPAGO_ACCESS_TOKEN` y `RESEND_API_KEY` vacías. En una base nueva, además, hay que dar los permisos que indica su `docs/ONBOARDING.md`, crear `tester@lumus.local` y marcarle el onboarding, los términos y un acceso gratis. Después, acá: `pnpm capture`.

El script oculta lo que no va en un aviso (franja de acceso gratis, negocio de prueba, pagos fijos atrasados). Las cifras animadas están escritas en las escenas: si se resiembra la base, hay que revisar que coincidan con las capturas.

## Interfaz real (prueba del 2026-12-07)

La interfaz de Lumus no se redibuja: `src/real/BudgetScene.tsx` **importa** `BudgetCard` del repo de Lumus (se busca en `../../../Lumus` o en `LUMUS_REPO`), con sus estilos compilados (`scripts/lumus-css.mjs`). El motion graphics va por fuera.

```
# en el repo de Lumus: la base local
npx supabase@2.122.1 start -x realtime,storage-api,imgproxy,inbucket,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
# acá: usuario de prueba, datos y .env.development.local (que apunta Lumus a la base local)
bash scripts/local-lumus.sh
# en Lumus: npm run dev -- -p 3100
pnpm setup && pnpm reference   # captura la tarjeta de la app y guarda sus datos
pnpm real                      # out/real/video.png (comparar con app.png) y clip.mp4
# al terminar, en Lumus: rm .env.development.local && npx supabase@2.122.1 stop
```

La CLI 3.x de Supabase no entiende el `config.toml` de Lumus: usar la 2.x.

## Reglas

Sin recomendar inversiones, sin prometer ahorro, sin números ni funciones inventadas, sin testimonios.
