# Texto detrás de la persona (ADR 0037, 2026-12-23)

Prueba fuera del sistema: una palabra gigante entre el fondo y la persona. Un modelo dice, cuadro por cuadro, qué píxeles son de la persona; se apilan el video, la palabra y la persona recortada.

```
uv venv out/venv && uv pip install -p out/venv/bin/python onnxruntime numpy pillow
mkdir -p out/model && curl -fL -o out/model/modnet.onnx https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx
out/venv/bin/python behind.py <video> <desde> <segundos> <PALABRA> <alto 0-1> <salida.mp4>
```

## Resultados (PC de la fábrica, 4 hilos, video de 576×1024)

| Modelo | Licencia | Peso | Por cuadro | Calidad |
|---|---|---|---|---|
| MediaPipe selfie | Apache 2.0 | 0,5 MB | 0,01 s | La cabeza bien; la mano en movimiento queda transparente |
| **MODNet** | Apache 2.0 | 26 MB | ~0,8 s, 450 MB de RAM | **Pelos sueltos y manos bien** |
| BiRefNet lite | MIT | 224 MB | más de 10 s (cortado a los 60 s; calidad sin ver) | Descartado por lento |

- Dos clips de 2 s con MODNet (sentado y parado): el borde del pelo no tiembla. Con la mano rápida contra algo oscuro aparece una mancha chica en uno o dos cuadros.
- El recorte incluye objetos cercanos (mesa, vaso): no molesta si la palabra va arriba, a la altura de la cabeza.
- **Servidor (ARM, 2 núcleos, 2026-12-23):** 1,03 s por cuadro (12 cuadros, prioridad mínima), 465 MB de RAM; el mismo recorte que en la PC (diferencia máxima, 1 de 255). Una palabra de 2 s: ~1 minuto. Se corrió desde una carpeta temporal, ya borrada, sin instalar nada.
- Sin medir: material de más resolución y otros fondos.
