# Pérdidas de cosecha

Calcula las **pérdidas de cosecha** de soja, trigo, maíz y girasol por el método de aros del INTA PRECOP:
granos (o g)/m², kg/ha, % del rendimiento y $ en el lote, con un semáforo según la tolerancia. Funciona sin conexión.

Usar: https://jmvgap.github.io/perdidas/ · Desde Chrome en Android: menú ⋮ → _Agregar a la pantalla principal_.
En iPhone: Safari → Compartir → _Agregar a inicio_.

Cada **ensayo** guarda lote, fecha, cosechadora y ubicación (opcional, por GPS) y varias **repeticiones**; muestra el
promedio, que se puede **compartir** (WhatsApp, correo), guardar en **PDF** o exportar a **CSV**. Los ensayos quedan
en el teléfono (☰). La app está en **español e inglés** (`js/i18n.js`): toma el idioma del teléfono y se cambia con
el botón EN/ES.

Es la migración de la app de App Inventor *PerdidasporcosechaUNLP* (2020), del equipo docente de Mecanización Agraria
(FCAyF, UNLP). Las fórmulas, constantes y redondeos son los de esa app, reconstruidos desde su APK.

## Cálculo (`js/calculo.js`)

Los 4 aros de cada tipo suman 1 m².

| | Soja / trigo | Maíz | Girasol |
|---|---|---|---|
| Precosecha | aros simples | espigas antes × k | aros simples + capítulos antes × k |
| Cabezal | aros abajo − aros simples | aros abajo + espigas después × k | aros abajo − aros simples + capítulos después × k |
| Cola | aros arriba | aros arriba | aros arriba |

- k = granos por unidad ÷ hileras ÷ 10 (el cuadro mide 10 m² por hilera: ancho del cabezal × 14,3 m a 0,70 m o
  19,2 m a 0,52 m). Maíz 495 granos por espiga, girasol 630 por capítulo; midiendo en gramos, granos × 10 ÷ granos
  cada 10 g por defecto: 150 g la espiga y 45 g el capítulo (la app original usaba 150 g para los dos).
- Si los aros ciegos de abajo juntan menos que los simples, el cabezal se toma como 0 y se avisa.
- Promedio del ensayo: se promedia lo medido en las repeticiones completas y se calcula con eso.
- kg/ha = granos/m² × 100 ÷ granos cada 10 g (o g/m² × 10), redondeado. % = kg/ha ÷ rendimiento × 100.
  $ = kg/ha ÷ 1000 × $/t × ha.
- Semáforo de cosecha, cabezal y cola: rojo si supera la tolerancia (repartida por la distribución esperada),
  amarillo si supera la mitad, verde si no. Igualar la tolerancia no la supera (la app original marcaba en rojo,
  por redondeo, una pérdida igual al límite, p. ej. 105 kg/ha con 150 × 0,7).
- Por defecto: granos cada 10 g 60 / 330 / 33 / 140; tolerancia 75 / 80 / 150 / 70 kg/ha; distribución
  cabezal-cola 70-30 (trigo 50-50).

`pruebas.html` compara el cálculo con casos resueltos a mano.

## Desarrollo

- Probar en la PC: `python -m http.server 8610 --bind 127.0.0.1` y abrir `http://127.0.0.1:8610/`.
- Al publicar cambios: subir `VERSION` en `js/app.js` (se usa como versión de Android) y en `sw.js` (para que los
  celulares descarguen la versión nueva).

### Android y Google Play

Igual que impactos y la calculadora de fertilización: `android/` es un contenedor WebView que sirve la web desde los
assets (`WebViewAssetLoader`). El puente `AndroidApp` comparte el informe, guarda el CSV donde elija el usuario e
imprime o guarda en PDF (`PrintManager`). Solo pide ubicación, y recién cuando se toca «Agregar ubicación»; no pide
internet.

- **Actions → «Crear keystore de firma»** (una sola vez): genera el keystore en un artifact privado. Cargar en
  *Settings → Secrets and variables → Actions*: `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` y `KEY_PASSWORD`.
- **Actions → «Compilar app Android»**: genera el APK de prueba y, con los secretos, el AAB firmado para Play. El
  `versionCode` es el número de corrida.
- La ficha de Play está en [`play/ficha.md`](play/ficha.md).

## Licencia

GPL-3.0. © 2026 Juan Manuel Vázquez.
