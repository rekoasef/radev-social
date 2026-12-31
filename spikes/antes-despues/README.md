# Muestra del formato «Antes y después»

Armada a mano con «eje radev»: la grabación y el corte de 31 s, en el mismo instante. No es parte del producto. Con Node 24, desde la raíz:

```
python3 spikes/antes-despues/build.py media/<grabación preparada>.mp4 <corte exportado>.mp4
CHROME=<chrome-headless-shell> node spikes/antes-despues/render.mjs stills 0,120   # cuadros sueltos
CHROME=<chrome-headless-shell> node spikes/antes-despues/render.mjs video          # out/antes-despues.mp4
```

`segments.json` dice de qué cuadro de la grabación sale cada tramo del corte; se obtuvo comparando el audio de los dos. `out/` no viaja con el repo.
