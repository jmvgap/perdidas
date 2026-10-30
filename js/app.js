// SPDX-License-Identifier: GPL-3.0-or-later
// Pérdidas de cosecha · © 2026 Juan Manuel Vázquez
// Interfaz: ensayos con repeticiones, resultados, historial, informes e idioma.
"use strict";

const VERSION = "1.1.0";
const URL_PUBLICA = "https://jmvgap.github.io/perdidas/";
const EN_APP_ANDROID = location.host === "appassets.androidplatform.net";
const CLAVE = "perdidas.v2";

const $ = (id) => document.getElementById(id);
const t = (clave, vars) => I18n.t(clave, vars);
const { CULTIVOS, MEDIDOS } = Calculo;
const PARAMS = ["hileras", "granos10g", "rinde", "precio", "superficie", "tolKg", "tolPct", "distCab", "distCola"];
const DATOS = ["lote", "maquina", "fecha"];
const FILAS = [["pre", "precosecha", ""], ["cos", "cosecha", ""], ["cab", "cabezal", "sub"], ["cola", "cola", "sub"], ["tot", "total", "total"]];

// estado = { idioma, ensayos: [ensayo], actualId }
// ensayo = { id, creado, fecha, lote, maquina, ubicacion: {lat, lon, prec} | null, cultivo, modo,
//   param: {campo: texto}, borrador: {campo: texto}, repeticiones: [{id, hora, campo: número}] }
// Los campos se guardan como texto, tal como se escribieron; las repeticiones, como números.
let estado = leer();
let calculado = false;
let resultadoRep = null;

// ------------------------------------------------------------ datos

function leer() {
  let e = null;
  try { e = JSON.parse(localStorage.getItem(CLAVE)); } catch (err) { /* sin almacenamiento */ }
  if (!e || !Array.isArray(e.ensayos)) e = { idioma: null, ensayos: [], actualId: null };
  return e;
}
function guardar() {
  try { localStorage.setItem(CLAVE, JSON.stringify(estado)); } catch (e) { /* sin almacenamiento */ }
}

const dos = (n) => String(n).padStart(2, "0");
const fechaHoy = () => { const d = new Date(); return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`; };
const horaAhora = () => { const d = new Date(); return `${dos(d.getHours())}:${dos(d.getMinutes())}`; };

function crearEnsayo(base) {
  const e = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), creado: Date.now(), fecha: fechaHoy(),
    lote: "", maquina: base ? base.maquina : "", ubicacion: null,
    cultivo: base ? base.cultivo : "soja", modo: base ? base.modo : "granos",
    param: base ? { ...base.param } : {}, borrador: {}, repeticiones: [],
  };
  if (!base) valoresPorDefecto(e);
  return e;
}

/** Ensayo en uso; descarta los vacíos que quedaron atrás. */
function actual() {
  let e = estado.ensayos.find((x) => x.id === estado.actualId);
  if (!e) {
    e = crearEnsayo(estado.ensayos[0]);
    estado.ensayos.unshift(e);
    estado.actualId = e.id;
  }
  return e;
}
const vacioEnsayo = (e) => !e.repeticiones.length && !e.lote && !MEDIDOS.some((k) => e.borrador[k]);

function valoresPorDefecto(e) {
  const c = CULTIVOS[e.cultivo];
  Object.assign(e.param, {
    granos10g: String(c.granos10g), tolKg: String(c.tolKg),
    distCab: String(Math.round(c.coefCab * 100)), distCola: String(Math.round(c.coefCola * 100)),
  });
  e.param.tolPct = tolPctTexto(e.param);
}

// ------------------------------------------------------------ números

/**
 * Lee un número escrito como lo escribe la gente: en español la coma es decimal; en
 * inglés la coma separa miles (3,500) salvo que no lo parezca (1,5). Si hay punto y
 * coma, el último es el decimal.
 */
function numero(texto) {
  let s = String(texto ?? "").trim().replace(/\s/g, "");
  if (s === "") return null;
  if (s.includes(".") && s.includes(",")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) {
    s = I18n.idioma === "en" && /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  }
  const v = Number(s);
  return isFinite(v) ? v : null;
}

const fmt = (v, d = 0) => (v == null || !isFinite(v) ? "—"
  : v.toLocaleString(I18n.locale(), { minimumFractionDigits: d, maximumFractionDigits: d }));
const fmtEntrada = (v, d = 1) => {
  if (v == null || !isFinite(v)) return "";
  const s = String(Math.round(v * 10 ** d) / 10 ** d);
  return I18n.idioma === "en" ? s : s.replace(".", ",");
};

function tolPctTexto(p) {
  const kg = numero(p.tolKg), rinde = numero(p.rinde);
  return kg != null && rinde > 0 ? fmtEntrada(Calculo.tolPctDesdeKg(kg, rinde)) : "";
}

// ------------------------------------------------------------ cálculo

/** Entrada para Calculo a partir de los parámetros del ensayo y de unas mediciones. */
function entradaDe(e, medidas) {
  const x = { cultivo: e.cultivo, modo: e.modo };
  for (const k of ["hileras", "granos10g", "rinde", "precio", "superficie", "tolKg"]) x[k] = numero(e.param[k]);
  const cab = numero(e.param.distCab), cola = numero(e.param.distCola);
  x.coefCab = cab == null ? null : cab / 100;
  x.coefCola = cola == null ? null : cola / 100;
  for (const k of MEDIDOS) x[k] = typeof medidas[k] === "number" ? medidas[k] : numero(medidas[k]);
  return x;
}

const resultadoDeRep = (e, rep) => Calculo.calcular(entradaDe(e, rep));
function resultadoPromedio(e) {
  const m = Calculo.promediar(e.cultivo, e.repeticiones);
  if (!m) return null;
  const r = Calculo.calcular(entradaDe(e, m));
  r.n = m.n;
  return r;
}

const nombreCampo = (k) => {
  if (k === "cuadroAntes" || k === "cuadroDespues") return `${t(unidades(actual()))}: ${t(k).toLowerCase()}`;
  return t(k);
};
const unidades = (e) => (e.cultivo === "maiz" ? "espigas" : "capitulos");

function calcular(mostrarFaltas) {
  const e = actual();
  document.querySelectorAll(".campo.falta").forEach((c) => c.classList.remove("falta"));
  const r = Calculo.calcular(entradaDe(e, e.borrador));
  resultadoRep = r.faltan.length ? null : r;
  if (r.faltan.length) {
    $("tarjeta-resultado").hidden = true;
    if (mostrarFaltas) {
      const clave = { vacio: "faltaVacio", cero: "faltaCero", negativo: "faltaNegativo" };
      $("faltan").textContent = t("completar", { lista: r.faltan.map((f) => t(clave[f.problema], { campo: nombreCampo(f.campo) })).join(", ") });
      $("faltan").hidden = false;
      for (const f of r.faltan) $(f.campo).closest(".campo").classList.add("falta");
    }
    return;
  }
  $("faltan").hidden = true;
  calculado = true;
  $("res-titulo").textContent = `${t("perdidas")} · ${t(e.cultivo)} · ${t("repeticion", { n: e.repeticiones.length + 1 })}`;
  $("res-rep").innerHTML = htmlResultado(r, e);
  $("tarjeta-resultado").hidden = false;
}

function htmlResultado(r, e) {
  const u = e.modo === "gramos" ? t("gM2") : t("granosM2");
  const tabla = `<div class="tabla-envoltura"><table><tr><th></th><th>${u}</th><th>${t("kgHa")}</th><th>${t("pct")}</th><th>${t("pesos")}</th></tr>` +
    FILAS.map(([k, clave, clase]) => {
      const f = r.filas[k], color = r.estado[k] ? ` class="${r.estado[k]}"` : "";
      return `<tr class="${clase}"><td>${t(clave)}</td><td>${fmt(f.m2, 0)}</td><td${color}>${fmt(f.kg, 0)}</td>` +
        `<td${color}>${fmt(f.pct, 1)}</td><td>${fmt(f.pesos, 0)}</td></tr>`;
    }).join("") + "</table></div>";
  const avisos = r.avisos.map((a) => `<div class="alerta aviso">⚠️ ${t(a)}</div>`).join("");
  let nota = r.dist ? t("reparto", { cab: r.dist.cab, cola: r.dist.cola }) : t("sinCosecha");
  const sinRinde = r.filas.tot.pct == null, sinPlata = r.filas.tot.pesos == null;
  if (sinRinde || sinPlata) {
    nota += t("paraVer", {
      que: [sinRinde && t("elPct"), sinPlata && t("losPesos")].filter(Boolean).join(t("y")),
      cuales: [sinRinde && t("elRinde"), sinPlata && t("precioSup")].filter(Boolean).join(t("y")),
    });
  }
  const leyenda = Object.values(r.estado).some(Boolean)
    ? `<p class="ayuda">${t("leyenda")} <span class="pastilla bajo">${t("nivelBajo")}</span> ` +
      `<span class="pastilla medio">${t("nivelMedio")}</span> <span class="pastilla alto">${t("nivelAlto")}</span></p>` : "";
  return avisos + tabla + `<p class="detalle">${escapar(nota)}</p>` + leyenda;
}

const escapar = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ------------------------------------------------------------ repeticiones y ensayo

function guardarRepeticion() {
  const e = actual();
  calcular(true);
  if (!resultadoRep) return;
  const rep = { id: Date.now().toString(36), hora: horaAhora() };
  const x = entradaDe(e, e.borrador);
  for (const k of Calculo.medidosDe(CULTIVOS[e.cultivo])) rep[k] = x[k];
  e.repeticiones.push(rep);
  e.borrador = {};
  for (const k of MEDIDOS) $(k).value = "";
  guardar();
  calculado = false;
  $("tarjeta-resultado").hidden = true;
  $("guardada").textContent = t("repGuardada", { n: e.repeticiones.length });
  $("guardada").hidden = false;
  pintarEnsayo();
  pintarTextos();
  $("tarjeta-mediciones").scrollIntoView({ behavior: "smooth", block: "start" });
}

function pintarEnsayo() {
  const e = actual();
  const r = resultadoPromedio(e);
  $("tarjeta-ensayo").hidden = !e.repeticiones.length;
  if (!e.repeticiones.length) return;
  $("ens-titulo").textContent = `${t("ensayo")} · ${e.lote || t("sinLote")} · ` +
    (r && r.n > 1 ? t("promedioN", { n: r.n }) : t("promedio1"));
  $("res-promedio").innerHTML = r && !r.faltan.length ? htmlResultado(r, e) : "";
  $("tabla-reps").innerHTML = htmlRepeticiones(e, true);
}

function htmlRepeticiones(e, conBorrar) {
  return `<tr><th>#</th><th>${t("precosecha")}</th><th>${t("cabezal")}</th><th>${t("cola")}</th><th>${t("total")}</th>${conBorrar ? "<th></th>" : ""}</tr>` +
    e.repeticiones.map((rep, i) => {
      const r = resultadoDeRep(e, rep), f = r.filas;
      const kg = (k) => (f ? fmt(f[k].kg, 0) : "—");
      return `<tr><td>${i + 1} <small>${rep.hora || ""}</small></td><td>${kg("pre")}</td><td>${kg("cab")}</td><td>${kg("cola")}</td><td>${kg("tot")}</td>` +
        (conBorrar ? `<td><button class="borrar" data-borrar-rep="${rep.id}" aria-label="${t("borrar")}">×</button></td>` : "") + "</tr>";
    }).join("") + `<tr><td colspan="${conBorrar ? 6 : 5}" class="nota-tabla">${t("kgHa")}</td></tr>`;
}

function cambiarA(ensayo) {
  const viejo = actual();
  if (viejo !== ensayo && vacioEnsayo(viejo)) estado.ensayos = estado.ensayos.filter((x) => x !== viejo);
  if (!estado.ensayos.includes(ensayo)) estado.ensayos.unshift(ensayo);
  estado.actualId = ensayo.id;
  guardar();
  calculado = false;
  $("tarjeta-resultado").hidden = true;
  $("faltan").hidden = true;
  $("guardada").hidden = true;
  cargarFormulario();
}

function nuevoEnsayo(cambios) {
  const e = crearEnsayo(actual());
  if (cambios) {
    Object.assign(e, cambios);
    if (cambios.cultivo) valoresPorDefecto(e);
  }
  cambiarA(e);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ------------------------------------------------------------ formulario

function cargarFormulario() {
  const e = actual();
  for (const k of DATOS) $(k).value = e[k] || "";
  for (const k of PARAMS) $(k).value = e.param[k] ?? "";
  for (const k of MEDIDOS) $(k).value = e.borrador[k] ?? "";
  pintarTextos();
  pintarEnsayo();
}

/** Todo lo que depende del idioma, el cultivo o el modo. */
function pintarTextos() {
  const e = actual(), c = CULTIVOS[e.cultivo];
  I18n.aplicar();
  $("btn-idioma").textContent = I18n.idioma === "es" ? "EN" : "ES";
  $("idioma").value = I18n.idioma;
  $("version").textContent = t("version", { v: VERSION });
  document.querySelectorAll("[data-cultivo]").forEach((b) => b.setAttribute("aria-checked", b.dataset.cultivo === e.cultivo));
  document.querySelectorAll("[data-modo]").forEach((b) => b.setAttribute("aria-checked", b.dataset.modo === e.modo));
  $("c-aroSimple").hidden = !c.arosSimples;
  $("bloque-cuadro").hidden = !c.cuadro;
  $("c-granos10g").hidden = e.modo === "gramos";
  $("num-rep").textContent = t("repeticionN", { n: e.repeticiones.length + 1 });
  $("txt-juntado").textContent = t("juntadoAros", { unidad: t(e.modo === "gramos" ? "gramos" : "granos") });
  const unid = t(unidades(e));
  $("txt-cuadro").textContent = t("caidasCuadro", { Unidades: unid[0].toUpperCase() + unid.slice(1) });
  $("img-metodo").src = c.cuadro ? `img/metodo-${e.cultivo}.jpg` : "img/metodo-aros.jpg";
  $("txt-metodo").textContent = c.cuadro
    ? t("esquemaCuadro", { simples: c.arosSimples ? t("esquemaSimples") : "", unidades: unid })
    : t("esquemaAros");
  const u = e.ubicacion;
  $("txt-ubicacion").innerHTML = u
    ? `<a href="${mapa(u)}" target="_blank" rel="noopener">${u.lat.toFixed(5)}, ${u.lon.toFixed(5)}</a> <small>${t("precision", { m: Math.round(u.prec) })}</small>`
    : "";
  $("btn-quitar-ubicacion").hidden = !u;
  $("btn-ubicacion").hidden = !!u;
}

const mapa = (u) => `https://www.google.com/maps?q=${u.lat.toFixed(6)},${u.lon.toFixed(6)}`;

function alEditar(k) {
  const e = actual();
  const v = $(k).value;
  if (DATOS.includes(k)) e[k] = v;
  else if (PARAMS.includes(k)) e.param[k] = v;
  else e.borrador[k] = v;
  if (k === "tolKg" || k === "rinde") { e.param.tolPct = tolPctTexto(e.param); $("tolPct").value = e.param.tolPct; }
  if (k === "tolPct") {
    const pct = numero(v), rinde = numero(e.param.rinde);
    if (pct != null && rinde > 0) { e.param.tolKg = String(Calculo.tolKgDesdePct(pct, rinde)); $("tolKg").value = e.param.tolKg; }
  }
  if (MEDIDOS.includes(k)) $("guardada").hidden = true;
  guardar();
  if (k === "lote") pintarEnsayo();
  else if (!DATOS.includes(k)) {
    if (calculado) calcular(false);
    if (PARAMS.includes(k)) pintarEnsayo();
  }
}

/** Cambiar cultivo o unidad: si ya hay repeticiones medidas de otra forma, es otro ensayo. */
function cambiarCultivoOModo(cambios) {
  const e = actual();
  if (e.repeticiones.length) {
    if (confirm(t("confirmarCambio"))) nuevoEnsayo(cambios);
    return;
  }
  Object.assign(e, cambios);
  if (cambios.cultivo) { valoresPorDefecto(e); for (const k of PARAMS) $(k).value = e.param[k] ?? ""; }
  guardar();
  pintarTextos();
  if (calculado) calcular(false);
}

// ------------------------------------------------------------ ubicación

function pedirUbicacion() {
  if (!navigator.geolocation) { alert(t("ubicacionNoDisponible")); return; }
  const e = actual();
  $("btn-ubicacion").disabled = true;
  $("txt-ubicacion").textContent = t("ubicacionBuscando");
  navigator.geolocation.getCurrentPosition((p) => {
    e.ubicacion = { lat: p.coords.latitude, lon: p.coords.longitude, prec: p.coords.accuracy };
    $("btn-ubicacion").disabled = false;
    guardar();
    pintarTextos();
  }, () => {
    $("btn-ubicacion").disabled = false;
    $("txt-ubicacion").textContent = "";
    alert(t("ubicacionError"));
  }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 60000 });
}

// ------------------------------------------------------------ informes

function fechaTexto(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString(I18n.locale());
}

function textoInforme(e) {
  const r = resultadoPromedio(e);
  const l = [`${t("informe")} · ${t(e.cultivo)}`];
  l.push([e.lote && `${t("lote")}: ${e.lote}`, fechaTexto(e.fecha), e.maquina && `${t("maquina")}: ${e.maquina}`].filter(Boolean).join(" · "));
  if (e.ubicacion) l.push(`${t("ubicacion")}: ${mapa(e.ubicacion)}`);
  if (r && !r.faltan.length) {
    l.push("", r.n > 1 ? t("promedioN", { n: r.n }) : t("promedio1"));
    const tol = numero(e.param.tolKg);
    for (const [k, clave] of FILAS) {
      const f = r.filas[k];
      let s = `${k === "cab" || k === "cola" ? "  " : ""}${t(clave)}: ${fmt(f.kg, 0)} ${t("kgHa")}`;
      if (f.pct != null) s += ` (${fmt(f.pct, 1)} %)`;
      if (f.pesos != null && k === "tot") s += ` · ${t("enLote", { pesos: "$ " + fmt(f.pesos, 0), ha: e.param.superficie })}`;
      if (k === "cos" && r.estado.cos) s += ` — ${t({ alto: "supera", medio: "masMitad", bajo: "dentro" }[r.estado.cos], { tol: fmt(tol, 0) })}`;
      l.push(s);
    }
    if (r.dist) l.push(t("reparto", { cab: r.dist.cab, cola: r.dist.cola }));
    for (const a of r.avisos) l.push("⚠️ " + t(a));
  }
  l.push("", t("generado"));
  return l.join("\n");
}

function compartir() {
  const texto = textoInforme(actual());
  if (window.AndroidApp && window.AndroidApp.compartir) { window.AndroidApp.compartir(texto); return; }
  if (navigator.share) { navigator.share({ text: texto }).catch(() => {}); return; }
  copiar(texto);
}

function copiar(texto) {
  const listo = () => alert(t("copiado"));
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(listo, () => copiarViejo(texto, listo));
  else copiarViejo(texto, listo);
}
function copiarViejo(texto, listo) {
  const a = Object.assign(document.createElement("textarea"), { value: texto });
  document.body.appendChild(a); a.select();
  try { document.execCommand("copy"); listo(); } catch (e) { /* nada */ }
  a.remove();
}

function htmlInforme(e) {
  const r = resultadoPromedio(e);
  const p = e.param, c = CULTIVOS[e.cultivo];
  const dato = (clave, v) => (v ? `<div><span>${t(clave)}</span><b>${escapar(v)}</b></div>` : "");
  const ubic = e.ubicacion ? `${e.ubicacion.lat.toFixed(5)}, ${e.ubicacion.lon.toFixed(5)}` : "";
  const parametros = [
    e.modo === "granos" && dato("granos10g", p.granos10g), dato("rinde", p.rinde), dato("precio", p.precio),
    dato("superficie", p.superficie), c.cuadro && dato("hileras", p.hileras),
    p.tolKg && dato("tolerancia", `${p.tolKg} ${t("kgHa")}${p.tolPct ? ` (${p.tolPct} %)` : ""}`),
    p.distCab && dato("distribucion", `${t("cabezal")} ${p.distCab} % · ${t("cola")} ${p.distCola} %`),
  ].filter(Boolean).join("");
  return `<h1>${t("informe")}</h1>` +
    `<div class="datos">${dato("cultivo", t(e.cultivo))}${dato("lote", e.lote)}${dato("fecha", fechaTexto(e.fecha))}` +
    `${dato("maquina", e.maquina)}${dato("ubicacion", ubic)}</div>` +
    `<h2>${t("parametros")}</h2><div class="datos">${parametros}</div>` +
    (r && !r.faltan.length ? `<h2>${r.n > 1 ? t("promedioN", { n: r.n }) : t("promedio1")}</h2>${htmlResultado(r, e)}` : "") +
    `<h2>${t("repeticiones")}</h2><table>${htmlRepeticiones(e, false)}</table>` +
    `<p class="pie">${t("generado")} · ${new Date().toLocaleString(I18n.locale())}</p>`;
}

function pdf() {
  const e = actual();
  $("informe").innerHTML = htmlInforme(e);
  const titulo = `${t("informe")} ${e.lote || ""} ${e.fecha}`.trim();
  if (window.AndroidApp && window.AndroidApp.imprimir) window.AndroidApp.imprimir(titulo);
  else {
    const anterior = document.title;
    document.title = titulo;
    window.print();
    document.title = anterior;
  }
}

function csv(ensayos) {
  const en = I18n.idioma === "en", sep = en ? "," : ";";
  const d = (v, k = 2) => (v == null || !isFinite(v) ? "" : (en ? String(Math.round(v * 10 ** k) / 10 ** k) : String(Math.round(v * 10 ** k) / 10 ** k).replace(".", ",")));
  const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const col = ["ensayo", "fecha", "lote", "maquina", "lat", "lon", "cultivo", "unidad", "repeticion", "hora",
    "aros_simples", "aros_ciegos_abajo", "aros_ciegos_arriba", "cuadro_antes", "cuadro_despues", "hileras",
    "granos_10g", "rinde_kg_ha", "precio_t", "superficie_ha", "tolerancia_kg_ha",
    "precosecha_kg_ha", "cabezal_kg_ha", "cola_kg_ha", "cosecha_kg_ha", "total_kg_ha",
    "precosecha_pct", "cabezal_pct", "cola_pct", "cosecha_pct", "total_pct", "total_pesos"];
  const enCol = ["trial", "date", "field", "combine", "lat", "lon", "crop", "unit", "repetition", "time",
    "open_rings", "covered_rings_under", "covered_rings_on_top", "plot_before", "plot_after", "rows",
    "grains_10g", "yield_kg_ha", "price_t", "area_ha", "tolerance_kg_ha",
    "preharvest_kg_ha", "header_kg_ha", "rear_kg_ha", "harvest_kg_ha", "total_kg_ha",
    "preharvest_pct", "header_pct", "rear_pct", "harvest_pct", "total_pct", "total_money"];
  const filas = [];
  ensayos.forEach((e, i) => {
    const fila = (nombre, medidas, r) => {
      const f = r && !r.faltan.length ? r.filas : null;
      const g = (k, c, dec) => (f ? d(f[k][c], dec) : "");
      filas.push([i + 1, q(e.fecha), q(e.lote), q(e.maquina), e.ubicacion ? d(e.ubicacion.lat, 6) : "", e.ubicacion ? d(e.ubicacion.lon, 6) : "",
        q(t(e.cultivo)), q(t(e.modo === "gramos" ? "gramos" : "granos")), q(nombre), q(medidas.hora || ""),
        ...MEDIDOS.map((k) => d(medidas[k])), q(e.param.hileras), q(e.param.granos10g), q(e.param.rinde), q(e.param.precio),
        q(e.param.superficie), q(e.param.tolKg),
        g("pre", "kg", 0), g("cab", "kg", 0), g("cola", "kg", 0), g("cos", "kg", 0), g("tot", "kg", 0),
        g("pre", "pct", 2), g("cab", "pct", 2), g("cola", "pct", 2), g("cos", "pct", 2), g("tot", "pct", 2), g("tot", "pesos", 0)].join(sep));
    };
    e.repeticiones.forEach((rep, j) => fila(String(j + 1), rep, resultadoDeRep(e, rep)));
    const m = Calculo.promediar(e.cultivo, e.repeticiones);
    if (m && m.n > 1) fila(en ? "average" : "promedio", m, Calculo.calcular(entradaDe(e, m)));
  });
  return "﻿" + (en ? enCol : col).join(sep) + "\n" + filas.join("\n") + "\n";
}

function descargar(nombre, contenido, tipo) {
  if (window.AndroidApp && window.AndroidApp.guardarArchivo) { window.AndroidApp.guardarArchivo(nombre, contenido, tipo); return; }
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nombre });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const nombreArchivo = (base) => `${base}_${fechaHoy()}.csv`.replace(/[^\w.\-]+/g, "_");

// ------------------------------------------------------------ historial

function pintarHistorial() {
  const lista = estado.ensayos.filter((e) => !vacioEnsayo(e) || e.id === estado.actualId).sort((a, b) => b.creado - a.creado);
  const utiles = lista.filter((e) => !vacioEnsayo(e));
  if (!utiles.length) { $("lista-ensayos").innerHTML = `<p class="ayuda">${t("historialVacio")}</p>`; return; }
  $("lista-ensayos").innerHTML = utiles.map((e) => {
    const r = resultadoPromedio(e);
    const tot = r && !r.faltan.length ? ` · ${t("total")} ${fmt(r.filas.tot.kg, 0)} ${t("kgHa")}` : "";
    const es = e.id === estado.actualId;
    return `<div class="item-ensayo${es ? " sel" : ""}"><div><b>${escapar(e.lote || t("sinLote"))}</b>${es ? ` <small>(${t("actual")})</small>` : ""}` +
      `<small class="linea">${fechaTexto(e.fecha)} · ${t(e.cultivo)} · ${t("reps", { n: e.repeticiones.length })}${tot}</small></div>` +
      (es ? "" : `<button class="btn chico sec" data-abrir="${e.id}">${t("abrir")}</button>`) +
      `<button class="borrar" data-borrar-ensayo="${e.id}" aria-label="${t("borrar")}">×</button></div>`;
  }).join("");
}

// ------------------------------------------------------------ paneles y eventos

function abrir(id) { if (id === "panel-historial") pintarHistorial(); $(id).hidden = false; }
function cerrarPaneles() {
  let algo = false;
  document.querySelectorAll(".panel").forEach((p) => { if (!p.hidden) { p.hidden = true; algo = true; } });
  return algo;
}
// Botón «atrás» de Android: primero cierra los paneles abiertos.
window.atrasApp = () => cerrarPaneles();

function cambiarIdioma(idioma) {
  I18n.idioma = idioma;
  estado.idioma = idioma;
  guardar();
  pintarTextos();
  pintarEnsayo();
  if (calculado) calcular(false);
  if (!$("panel-historial").hidden) pintarHistorial();
}

function iniciar() {
  I18n.idioma = estado.idioma || I18n.delSistema();
  if (EN_APP_ANDROID) {
    $("link-privacidad").href = URL_PUBLICA + "privacidad.html";
  } else if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  cargarFormulario();

  for (const k of [...DATOS, ...PARAMS, ...MEDIDOS]) $(k).addEventListener("input", () => alEditar(k));
  document.querySelectorAll("[data-cultivo]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.cultivo !== actual().cultivo) cambiarCultivoOModo({ cultivo: b.dataset.cultivo });
  }));
  document.querySelectorAll("[data-modo]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.modo !== actual().modo) cambiarCultivoOModo({ modo: b.dataset.modo });
  }));
  $("btn-defecto").addEventListener("click", () => {
    const e = actual();
    valoresPorDefecto(e);
    for (const k of PARAMS) $(k).value = e.param[k] ?? "";
    guardar(); pintarEnsayo();
    if (calculado) calcular(false);
  });
  $("btn-calcular").addEventListener("click", () => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    calcular(true);
    ($("tarjeta-resultado").hidden ? $("faltan") : $("tarjeta-resultado")).scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("btn-guardar-rep").addEventListener("click", guardarRepeticion);
  $("tabla-reps").addEventListener("click", (ev) => {
    const id = ev.target.dataset && ev.target.dataset.borrarRep;
    if (!id) return;
    const e = actual(), i = e.repeticiones.findIndex((r) => r.id === id);
    if (i < 0 || !confirm(t("confirmarBorrarRep", { n: i + 1 }))) return;
    e.repeticiones.splice(i, 1);
    guardar(); pintarEnsayo(); pintarTextos();
  });
  $("btn-compartir").addEventListener("click", compartir);
  $("btn-pdf").addEventListener("click", pdf);
  $("btn-csv").addEventListener("click", () => {
    const e = actual();
    descargar(nombreArchivo(`${I18n.idioma === "en" ? "losses" : "perdidas"}_${e.lote || ""}`), csv([e]), "text/csv");
  });
  $("btn-csv-todo").addEventListener("click", () => {
    const todos = estado.ensayos.filter((e) => e.repeticiones.length).sort((a, b) => a.creado - b.creado);
    descargar(nombreArchivo(I18n.idioma === "en" ? "losses_all" : "perdidas_todos"), csv(todos), "text/csv");
  });
  for (const id of ["btn-nuevo", "btn-nuevo-2"]) $(id).addEventListener("click", () => { cerrarPaneles(); nuevoEnsayo(); });
  $("lista-ensayos").addEventListener("click", (ev) => {
    const d = ev.target.dataset || {};
    if (d.abrir) {
      const e = estado.ensayos.find((x) => x.id === d.abrir);
      if (e) { cambiarA(e); cerrarPaneles(); window.scrollTo({ top: 0 }); }
    } else if (d.borrarEnsayo) {
      const e = estado.ensayos.find((x) => x.id === d.borrarEnsayo);
      if (!e || !confirm(t("confirmarBorrarEnsayo", { nombre: e.lote || t("sinLote") }))) return;
      estado.ensayos = estado.ensayos.filter((x) => x !== e);
      if (e.id === estado.actualId) { estado.actualId = null; cambiarA(actual()); }
      guardar(); pintarHistorial();
    }
  });
  $("btn-ubicacion").addEventListener("click", pedirUbicacion);
  $("btn-quitar-ubicacion").addEventListener("click", () => { actual().ubicacion = null; guardar(); pintarTextos(); });
  $("btn-idioma").addEventListener("click", () => cambiarIdioma(I18n.idioma === "es" ? "en" : "es"));
  $("idioma").addEventListener("change", (ev) => cambiarIdioma(ev.target.value));
  $("btn-historial").addEventListener("click", () => abrir("panel-historial"));
  $("btn-ayuda").addEventListener("click", () => abrir("panel-ayuda"));
  $("btn-acerca").addEventListener("click", () => abrir("panel-acerca"));
  document.querySelectorAll("[data-cerrar]").forEach((b) => b.addEventListener("click", cerrarPaneles));
  document.querySelectorAll(".panel").forEach((p) => p.addEventListener("click", (ev) => { if (ev.target === p) cerrarPaneles(); }));
}

iniciar();
