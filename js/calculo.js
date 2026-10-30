// SPDX-License-Identifier: GPL-3.0-or-later
// Pérdidas de cosecha · © 2026 Juan Manuel Vázquez
// Cálculo de pérdidas por el método de aros (INTA PRECOP). Es la lógica de la app
// de App Inventor (2020), con sus fórmulas y constantes, más las correcciones
// anotadas en el README. No tiene textos: los problemas se informan con códigos
// que la interfaz traduce.
"use strict";

(function (raiz) {
  // Valores por defecto de cada cultivo (los que cargaba la app original).
  // granos10g: granos en 10 g · tolKg: tolerancia de pérdidas de cosecha (kg/ha) ·
  // coefCab/coefCola: distribución esperada de esa tolerancia entre cabezal y cola ·
  // granosPorUnidad: granos por espiga (maíz) o capítulo (girasol).
  const CULTIVOS = {
    soja: { granos10g: 60, tolKg: 75, coefCab: 0.7, coefCola: 0.3, cuadro: false, arosSimples: true },
    trigo: { granos10g: 330, tolKg: 80, coefCab: 0.5, coefCola: 0.5, cuadro: false, arosSimples: true },
    maiz: { granos10g: 33, tolKg: 150, coefCab: 0.7, coefCola: 0.3, cuadro: true, arosSimples: false, granosPorUnidad: 495 },
    girasol: { granos10g: 140, tolKg: 70, coefCab: 0.7, coefCola: 0.3, cuadro: true, arosSimples: true, granosPorUnidad: 630 },
  };
  // Lo que se mide en cada repetición (el resto son parámetros del ensayo).
  const MEDIDOS = ["aroSimple", "aroAbajo", "aroArriba", "cuadroAntes", "cuadroDespues"];

  // Midiendo en gramos, el peso de una espiga o capítulo sale de sus granos y del peso
  // de grano por defecto del cultivo: maíz 495 × 10 / 33 = 150 g (el valor de la app
  // original, que lo usaba también para girasol), girasol 630 × 10 / 140 = 45 g.
  const gramosPorUnidad = (c) => (c.granosPorUnidad * 10) / c.granos10g;
  // El cuadro mide el ancho del cabezal por 14,3 m (a 0,70 m) o 19,2 m (a 0,52 m):
  // 10 m² por cada hilera del cabezal.
  const M2_POR_HILERA = 10;

  const vacio = (v) => v == null || v === "" || !isFinite(v);

  /**
   * entrada: { cultivo, modo: "granos" | "gramos", aroSimple, aroAbajo, aroArriba,
   *   cuadroAntes, cuadroDespues, hileras, granos10g, rinde, precio, superficie,
   *   tolKg, coefCab, coefCola }  (números; null si el campo está vacío)
   * Los aros suman 1 m², así que lo medido en ellos ya está en granos/m² o g/m².
   */
  function calcular(e) {
    const c = CULTIVOS[e.cultivo];
    if (!c) throw new Error("Cultivo desconocido: " + e.cultivo);
    const granos = e.modo !== "gramos";

    // Problemas de la entrada: { campo, problema: "vacio" | "cero" | "negativo" }.
    const faltan = [];
    const pedir = (k) => { if (vacio(e[k])) faltan.push({ campo: k, problema: "vacio" }); };
    const positivo = (k) => { if (!vacio(e[k]) && e[k] <= 0) faltan.push({ campo: k, problema: "cero" }); };
    const medidos = medidosDe(c);
    medidos.forEach(pedir);
    if (c.cuadro) { pedir("hileras"); positivo("hileras"); }
    if (granos) { pedir("granos10g"); positivo("granos10g"); }
    for (const k of medidos) if (!vacio(e[k]) && e[k] < 0) faltan.push({ campo: k, problema: "negativo" });
    if (faltan.length) return { faltan };

    // Lo que aporta cada espiga o capítulo caído en el cuadro, por m².
    const porUnidad = granos ? c.granosPorUnidad : c.cuadro ? gramosPorUnidad(c) : null;
    const cuadro = (n) => (n / e.hileras) * porUnidad / M2_POR_HILERA;

    // Pérdidas en granos/m² (o g/m²).
    let pre, cab;
    const cola = e.aroArriba;
    if (!c.cuadro) {
      pre = e.aroSimple;
      cab = e.aroAbajo - e.aroSimple;
    } else if (!c.arosSimples) {          // maíz: no se desgrana, sin aros simples
      pre = cuadro(e.cuadroAntes);
      cab = e.aroAbajo + cuadro(e.cuadroDespues);
    } else {                              // girasol
      pre = e.aroSimple + cuadro(e.cuadroAntes);
      cab = e.aroAbajo - e.aroSimple + cuadro(e.cuadroDespues);
    }
    // Si los aros ciegos de abajo juntaron menos que los simples (variación del muestreo),
    // el cabezal daría negativo: se toma 0 y se avisa.
    const avisos = [];
    if (cab < 0) {
      avisos.push("cabezalNegativo");
      cab = 0;
    }
    const cos = cab + cola;
    const tot = cos + pre;

    // kg/ha: granos/m² × 100 / (granos/10 g), o g/m² × 10. Se guardan redondeados.
    const aKg = (x) => Math.round(granos ? (x * 100) / e.granos10g : x * 10);
    const kg = { pre: aKg(pre), cab: aKg(cab), cola: aKg(cola), cos: aKg(cos), tot: aKg(tot) };

    // % del rendimiento.
    const conRinde = !vacio(e.rinde) && e.rinde > 0;
    const pct = (k) => (conRinde ? (k / e.rinde) * 100 : null);
    const p = { pre: pct(kg.pre), cab: pct(kg.cab), cola: pct(kg.cola) };
    p.cos = conRinde ? p.cab + p.cola : null;
    p.tot = conRinde ? p.cos + p.pre : null;

    // $ en el lote: kg/ha ÷ 1000 × $/t × ha.
    const conPlata = !vacio(e.precio) && !vacio(e.superficie);
    const plata = (k) => (conPlata ? Math.round((k / 1000) * e.precio * e.superficie) : null);

    const valores = { pre, cab, cola, cos, tot };
    const filas = {};
    for (const k of ["pre", "cos", "cab", "cola", "tot"]) {
      filas[k] = { m2: valores[k], kg: kg[k], pct: p[k], pesos: plata(kg[k]) };
    }

    // Distribución de las pérdidas de cosecha entre cabezal y cola.
    const dist = cos > 0 ? { cab: Math.round((cab / cos) * 100), cola: Math.round((cola / cos) * 100) } : null;

    // Semáforo: rojo si supera la tolerancia (repartida entre cabezal y cola), amarillo si
    // supera la mitad, verde si no. Sin tolerancia o sin distribución esperada, no se colorea.
    // El límite se redondea para que, por ejemplo, 150 × 0,7 sea 105 y no 104,9999…
    const limpio = (x) => Math.round(x * 1e6) / 1e6;
    const nivel = (valor, limite) => (limite == null ? null
      : valor > limpio(limite) ? "alto" : valor > limpio(limite / 2) ? "medio" : "bajo");
    const conTol = !vacio(e.tolKg);
    const conDist = !vacio(e.coefCab) && !vacio(e.coefCola);
    const estado = {
      cos: nivel(kg.cos, conTol ? e.tolKg : null),
      cab: nivel(kg.cab, conTol && conDist ? e.tolKg * e.coefCab : null),
      cola: nivel(kg.cola, conTol && conDist ? e.tolKg * e.coefCola : null),
    };

    return { faltan: [], avisos, filas, dist, estado };
  }

  /** Campos que se miden en el lote para este cultivo. */
  function medidosDe(c) {
    return MEDIDOS.filter((k) => (k === "aroSimple" ? c.arosSimples : /^cuadro/.test(k) ? c.cuadro : true));
  }

  /**
   * Promedio de las repeticiones: promedia lo medido en cada una (que es lineal en las
   * pérdidas) y deja los parámetros como están. Cuenta solo las repeticiones completas.
   */
  function promediar(cultivo, repeticiones) {
    const campos = medidosDe(CULTIVOS[cultivo]);
    const completas = repeticiones.filter((r) => campos.every((k) => !vacio(r[k])));
    if (!completas.length) return null;
    const m = { n: completas.length };
    for (const k of campos) m[k] = completas.reduce((s, r) => s + r[k], 0) / completas.length;
    return m;
  }

  /** Tolerancia en kg/ha a partir del % del rendimiento (sin decimales, como la app original). */
  const tolKgDesdePct = (pct, rinde) => Math.round((rinde * pct) / 100);
  /** Tolerancia en % del rendimiento a partir de kg/ha (un decimal). */
  const tolPctDesdeKg = (kg, rinde) => Math.round((kg / rinde) * 1000) / 10;

  const api = { CULTIVOS, MEDIDOS, gramosPorUnidad, M2_POR_HILERA, calcular, medidosDe, promediar, tolKgDesdePct, tolPctDesdeKg };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Calculo = api;
})(typeof self !== "undefined" ? self : this);
