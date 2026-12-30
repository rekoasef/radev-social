# Muestra del formato «Panel» (ADR 0054, P1)

Armada a mano sobre la grabación de «eje radev». No es parte del producto. Con Node 24 y Postgres arriba:

```
cd apps/video-worker
export PATH=$PWD/node_modules/.bin:$PATH MATTE_MODEL_DIR=<carpeta con modnet.onnx, está en la imagen del video-worker>
node ../../scripts/with-root-env.mjs tsx ../../spikes/panel/build.ts data        # tiempos, cámara y sonidos
node ../../scripts/with-root-env.mjs tsx ../../spikes/panel/build.ts masks 0 1   # recorte (parte 0 de 1); sigue donde quedó
cd ../.. && CHROME=<chrome-headless-shell> node spikes/panel/render.mjs video    # out/panel.mp4
```

`out/` no viaja con el repo.
