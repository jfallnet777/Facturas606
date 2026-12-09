"use strict";
// Factura 606 — versión para contadores con varios clientes.
// Pantalla y almacenamiento. Las reglas fiscales están en reglas606.js y la lectura de facturas en lector.js.

// =====================================================================
//  Versión y protección contra archivos mezclados
// =====================================================================
const VERSION_APP = "2026.12.08-12";

async function limpiarYRecargar() {
  try {
    if ("serviceWorker" in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
  } catch {}
  location.replace(location.pathname + "?act=" + Date.now() + location.hash);
}

// Si algo falla al iniciar, mostrar qué pasó en vez de dejar la pantalla vacía
let _errorMostrado = false;
function pantallaError(detalle) {
  if (_errorMostrado || String(detalle).includes("__recargando__")) return;
  _errorMostrado = true;
  const d = document.createElement("div");
  d.setAttribute("role", "alert");
  d.style.cssText = "position:fixed;inset:0;z-index:9999;background:#E4E9EE;color:#1B1D22;font:16px/1.45 system-ui,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px";
  d.innerHTML = `<div style="max-width:420px;background:#fff;border-radius:20px;padding:24px;box-shadow:0 8px 30px rgba(15,27,61,.15)">
    <h2 style="margin:0 0 8px;font-size:1.25rem">La app no terminó de cargar</h2>
    <p style="margin:0 0 14px;color:#444C59">Casi siempre es porque el celular mezcló archivos viejos con nuevos después de una actualización. Toca <b>Actualizar ahora</b>. Tus clientes y facturas no se borran.</p>
    <button id="errAct" style="width:100%;padding:14px;border:0;border-radius:12px;background:#1B1D22;color:#fff;font-weight:700;font-size:1rem;margin-bottom:8px">Actualizar ahora</button>
    <button id="errResp" style="width:100%;padding:12px;border:1.5px solid #1B1D22;border-radius:12px;background:#fff;color:#1B1D22;font-weight:700">Guardar un respaldo de mis datos</button>
    <p style="margin:14px 0 0;font-size:.8rem;color:#5F6876">Detalle: <span id="errDet"></span><br>Versión del código: ${VERSION_APP}, de la página: ${document.documentElement.dataset.version || "anterior"}</p>
  </div>`;
  document.body.appendChild(d);
  d.querySelector("#errDet").textContent = String(detalle).slice(0, 200);
  d.querySelector("#errAct").onclick = limpiarYRecargar;
  d.querySelector("#errResp").onclick = async () => {
    const datos = {};
    try { for (const k of Object.keys(localStorage)) if (k.startsWith("f606_")) datos[k] = localStorage.getItem(k); } catch {}
    try { if (await DB.iniciar()) { const t = await DB.leerTodo(); for (const k of Object.keys(t)) datos[k] = JSON.stringify(t[k]); } } catch {}
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: "factura606-crudo", datos }, null, 1)], { type: "application/json" }));
    a.download = "respaldo_factura606_emergencia.json"; document.body.appendChild(a); a.click(); a.remove();
  };
}
window.addEventListener("error", (e) => pantallaError(e.message || e.error || "error desconocido"));
window.addEventListener("unhandledrejection", (e) => console.error(e.reason));

// La página (index.html) y el código deben ser de la misma versión
(() => {
  const vPagina = document.documentElement.dataset.version;
  if (vPagina === VERSION_APP) { try { sessionStorage.removeItem("f606_rep"); } catch {} return; }
  let yaIntento = false;
  try { yaIntento = !!sessionStorage.getItem("f606_rep"); sessionStorage.setItem("f606_rep", "1"); } catch {}
  if (!yaIntento) { limpiarYRecargar(); throw new Error("__recargando__"); }
  pantallaError(`El index.html que entrega GitHub es de otra versión (${vPagina || "anterior"}). Sube de nuevo todos los archivos, incluido index.html.`);
  throw new Error("__recargando__");
})();

// =====================================================================
//  Almacenamiento: IndexedDB (sin el límite de 5 MB de localStorage)
// =====================================================================
const CLAVES = ["f606_cfg", "f606_clientes", "f606_facturas", "f606_suplidores", "f606_cliente", "f606_periodo", "f606_borradas"];
const DB = (() => {
  let db = null;
  const abrir = () => new Promise((res, rej) => {
    const r = indexedDB.open("factura606", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("bloqueada"));
  });
  return {
    async iniciar() { if (db) return true; try { if (!window.indexedDB) return false; db = await abrir(); return true; } catch { db = null; return false; } },
    get activo() { return !!db; },
    leerTodo() {
      return new Promise((res, rej) => {
        const o = {}, t = db.transaction("kv"), c = t.objectStore("kv").openCursor();
        c.onsuccess = () => { const k = c.result; if (k) { o[k.key] = k.value; k.continue(); } };
        t.oncomplete = () => res(o); t.onerror = () => rej(t.error);
      });
    },
    escribir(pares) {
      return new Promise((res, rej) => {
        const t = db.transaction("kv", "readwrite"), s = t.objectStore("kv");
        for (const [k, v] of Object.entries(pares)) s.put(v, k);
        t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
      });
    },
    borrarTodo() {
      return new Promise((res, rej) => {
        const t = db.transaction("kv", "readwrite"); t.objectStore("kv").clear();
        t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
      });
    },
  };
})();

const leerLS = (k) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : undefined; } catch { return undefined; } };
const almacen = {
  _pend: {}, _t: null,
  guardar(k, v) {
    if (!DB.activo) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast("No se pudo guardar: el almacenamiento está lleno o bloqueado"); }
      return;
    }
    this._pend[k] = v;
    if (!this._t) this._t = setTimeout(() => this.vaciar(), 0);
  },
  async vaciar() {
    clearTimeout(this._t); this._t = null;
    const p = this._pend; this._pend = {};
    if (!Object.keys(p).length) return;
    try { await DB.escribir(p); } catch { toast("No se pudo guardar: el almacenamiento está lleno o bloqueado"); }
  },
};
window.addEventListener("pagehide", () => almacen.vaciar());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") almacen.vaciar(); });

async function cargarDatos() {
  const desdeLS = () => { const o = {}; for (const k of CLAVES) { const v = leerLS(k); if (v !== undefined) o[k] = v; } return o; };
  if (!(await DB.iniciar())) return desdeLS();
  let d = await DB.leerTodo();
  if (!d.f606_clientes && !d.f606_facturas) {
    // Primera vez con IndexedDB: pasar los datos de la versión anterior (localStorage queda como copia)
    const ls = desdeLS();
    if (Object.keys(ls).length) { await DB.escribir(ls); d = ls; }
  }
  return d;
}

// Estado (se llena en iniciar())
let cfg = { tema: "auto", bienvenida: false, casillas: null, respaldo: 0, ocrConQR: true };
let clientes = [], facturas = [], sup = {}, clienteId = null, borradas = {};
let hoy = new Date();
const mesDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
// Por defecto: hasta el día 15 se trabaja el mes anterior (el que vence); después, el mes en curso.
const perDefecto = () => mesDe(new Date(hoy.getFullYear(), hoy.getMonth() - (hoy.getDate() <= 15 ? 1 : 0), 1));
let periodo = perDefecto();
let filtro = "todas", busqueda = "", busquedaCli = "";
let rango = null; // período de exportación {d, h}; null = el mes del panel

function guardarTodo() {
  _dup = null;
  alinearPeriodos(facturas); // cada factura va al mes de su fecha (sirve para todo: captura, edición, respaldos, otros equipos)
  almacen.guardar("f606_clientes", clientes);
  almacen.guardar("f606_facturas", facturas);
  almacen.guardar("f606_suplidores", sup);
  almacen.guardar("f606_cliente", clienteId);
  almacen.guardar("f606_cfg", cfg);
  almacen.guardar("f606_borradas", borradas);
}

// =====================================================================
//  Utilidades
// =====================================================================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
const money = (v) => n(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const mesNombre = (p) => { const [a, m] = p.split("-"); return `${MESES[+m - 1].toLowerCase()} ${a}`; };
const iniciales = (s) => (String(s || "?").replace(/\b(SRL|SAS|SA|EIRL|DE|DEL|LA|EL|LOS|LAS)\b/gi, "").match(/[A-Za-zÁÉÍÓÚÑ0-9]+/g) || ["?"]).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const cliente = () => clientes.find((c) => c.id === clienteId) || null;
const clienteDe = (f) => clientes.find((c) => c.id === f.clienteId) || null;
const facturasDe = (cid, per = periodo) => facturas.filter((f) => f.clienteId === cid && f.periodo === per);
const diasDesde = (ts) => Math.floor((Date.now() - ts) / 864e5);

// Índice de duplicadas (cliente + RNC + e-NCF), se rehace cuando cambian las facturas
let _dup = null;
const claveDup = (f) => `${f.clienteId}|${soloDigitos(f.rnc)}|${String(f.ncf || "").toUpperCase()}`;
function esDuplicada(f) {
  if (!_dup) { _dup = new Map(); for (const x of facturas) { const k = claveDup(x); _dup.set(k, (_dup.get(k) || []).concat(x.id)); } }
  return (_dup.get(claveDup(f)) || []).some((id) => id !== f.id);
}
const avisosDe = (f) => validar(f, { cliente: clienteDe(f), esDuplicada });
const necesitaRevision = (f) => avisosDe(f).length > 0;

// Colores de carpeta (fondo y texto con buen contraste)
// Colores de carpeta (12). Los 8 primeros no cambian de orden: los clientes guardan el número de su color.
const COLORES = [
  { c: "#F6C344", t: "#2B2000", n: "Amarillo" }, { c: "#3B5BDB", t: "#FFFFFF", n: "Azul" }, { c: "#2AA772", t: "#062A1B", n: "Verde" }, { c: "#FF8A65", t: "#2B1007", n: "Coral" },
  { c: "#7DD3FC", t: "#062033", n: "Celeste" }, { c: "#B197FC", t: "#1E1240", n: "Lila" }, { c: "#F783AC", t: "#2D0A18", n: "Rosa" }, { c: "#A3B1C2", t: "#141A22", n: "Gris" },
  { c: "#14B8A6", t: "#032B27", n: "Turquesa" }, { c: "#A3D94E", t: "#1A2A05", n: "Lima" }, { c: "#E5484D", t: "#FFFFFF", n: "Rojo" }, { c: "#B07A4F", t: "#FFFFFF", n: "Canela" },
];
// Color propio (cualquier color): c.color = "propio" y c.colorPropio = "#rrggbb". El texto se elige blanco u oscuro según el fondo.
const HEX = /^#[0-9a-f]{6}$/i;
function textoSobre(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.22 ? "#16181F" : "#FFFFFF";
}
const colorDe = (c) => {
  if (c && c.color === "propio" && HEX.test(c.colorPropio || "")) return { c: c.colorPropio, t: textoSobre(c.colorPropio) };
  return COLORES[(c && Number.isInteger(c.color) ? c.color : Math.max(0, clientes.indexOf(c))) % COLORES.length];
};
const vars = (c) => { const k = colorDe(c); return `--c:${k.c};--t:${k.t}`; };

function nuevoCliente(extra = {}) {
  return Object.assign({ id: uid(), nombre: "", rnc: "", tipo: "02", pago: "01", destino: "bienes", memo: {}, enviados: {}, color: clientes.length % COLORES.length, modificado: Date.now() }, extra);
}

function fechaCorta(iso) {
  if (!iso) return "Sin fecha";
  const [, m, d] = iso.split("-");
  return `${+d} ${MESES[+m - 1].slice(0, 3).toLowerCase()}`;
}

// =====================================================================
//  Movimiento: transiciones y animaciones (todo se apaga con "reducir movimiento")
// =====================================================================
const quieto = matchMedia("(prefers-reduced-motion: reduce)");
let vistaPrev = null, _entT;

// Reinicia una animación de CSS poniendo la clase otra vez
function reanimar(el, clase) {
  if (!el || quieto.matches) return;
  el.classList.remove(clase); void el.offsetWidth; el.classList.add(clase);
}

// Al cambiar de sección, la vista entra desde el lado hacia el que vas y sus piezas aparecen una tras otra
const ESCALON = ".bloque-c, .pila > *, #listaClientes > *, .modo, .filas > .fila, .tr-exp, .cifras-det, .progreso, .excel-hero, .guia, .pill, .aviso-rev, .aviso-respaldo, .checklist li, .grupo, .seccion-tit, .rango, .resumen-lista, .det-cli";
function escalonar(root) {
  if (quieto.matches) return;
  root.querySelectorAll(ESCALON).forEach((e, i) => { e.classList.add("esc"); e.style.setProperty("--d", Math.min(i, 14)); });
  document.body.classList.add("entrando");
  clearTimeout(_entT); _entT = setTimeout(() => document.body.classList.remove("entrando"), 1200);
}
function animarEntrada(v) {
  const el = $("#v-" + v), i = VISTAS.indexOf(v), j = VISTAS.indexOf(vistaPrev);
  vistaPrev = v;
  moverIndicador();
  if (quieto.matches) return;
  ["va-der", "va-izq", "va-abajo"].forEach((c) => el.classList.remove(c));
  void el.offsetWidth;
  el.classList.add(j < 0 || i === j ? "va-abajo" : i > j ? "va-der" : "va-izq");
  escalonar(el); contarCifras(el);
}

// Al cambiar de mes: el nombre del mes se desliza y las cifras vuelven a contar
function animarCambioMes(dir) {
  if (quieto.matches) return;
  reanimar($("#heroMes"), dir > 0 ? "mes-sig" : "mes-ant");
  reanimar($("#perLabel"), "cambia");
  const el = $("#v-" + vista);
  escalonar(el); contarCifras(el);
}

// Cifras que cuentan desde cero (elementos con data-n; data-dec="1" para montos)
const cifra = (v, dec) => `<span data-n="${v}"${dec ? ' data-dec="1"' : ""}>${dec ? money(v) : v}</span>`;
function contarCifras(root) {
  if (quieto.matches) return;
  root.querySelectorAll("[data-n]").forEach((el) => {
    const fin = parseFloat(el.dataset.n), dec = !!el.dataset.dec;
    if (!fin) return;
    const t0 = performance.now(), dur = 850;
    const paso = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = dec ? money(fin * e) : String(Math.round(fin * e));
      if (p < 1 && el.isConnected) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  });
}

// Indicador del menú que se desliza hasta la sección activa
const navInd = document.createElement("span");
navInd.className = "nav-ind"; navInd.setAttribute("aria-hidden", "true");
$(".nav").prepend(navInd);
function moverIndicador() {
  const a = $(".nav a.on");
  if (!a || a.classList.contains("nav-scan") || !a.offsetWidth) { navInd.classList.remove("ver"); return; }
  const nr = $(".nav").getBoundingClientRect(), r = a.getBoundingClientRect();
  const primera = !navInd.classList.contains("ver");
  if (primera) navInd.style.transition = "none";
  navInd.style.setProperty("--x", r.left - nr.left + "px");
  navInd.style.setProperty("--y", r.top - nr.top + "px");
  navInd.style.width = r.width + "px"; navInd.style.height = r.height + "px";
  if (primera) { void navInd.offsetWidth; navInd.style.transition = ""; }
  navInd.classList.add("ver");
}
window.addEventListener("resize", moverIndicador);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(moverIndicador);

// Barra superior de vidrio al desplazar
const pintarBarra = () => $(".top").classList.toggle("flota", window.scrollY > 6);
window.addEventListener("scroll", pintarBarra, { passive: true });

// Segmentos: la pastilla se desliza al botón elegido
function syncSeg(s) {
  const bs = [...s.querySelectorAll(":scope > button")], i = bs.findIndex((b) => b.classList.contains("on"));
  s.style.setProperty("--i", Math.max(i, 0)); s.style.setProperty("--hay", i < 0 ? 0 : 1);
}
const obsSeg = new MutationObserver((ms) => ms.forEach((m) => { const s = m.target.closest && m.target.closest(".segmento"); if (s) syncSeg(s); }));
$$(".segmento").forEach((s) => { syncSeg(s); obsSeg.observe(s, { attributes: true, subtree: true, attributeFilter: ["class"] }); });

// Un destello breve solo en los momentos clave (Excel descargado, enviado a la DGII)
function celebrar(el) { reanimar(el, "hecho"); if (el) setTimeout(() => el.classList.remove("hecho"), 1200); }

const TOAST_OK = /^(Suplidor guardado|\d+ suplidor|Listo, se deshizo|Contraseña (creada|cambiada|quitada)|Descargado|Guardada|Factura (guardada|actualizada)|Cliente (agregado|actualizado)|Marcado como enviado|Listo|ITBIS confirmado|Revisión terminada|Casillas|Datos enviados|\d+ (archivos|clientes|facturas|factura))/;
let _toastT;
function toast(msg, accion) {
  $("#toast").classList.toggle("ok", TOAST_OK.test(msg));
  $("#toastTxt").textContent = msg;
  const b = $("#toastBtn");
  b.hidden = !accion;
  if (accion) { b.textContent = accion.texto; b.onclick = () => { $("#toast").classList.remove("on"); accion.fn(); }; }
  $("#toast").classList.add("on");
  clearTimeout(_toastT);
  _toastT = setTimeout(() => $("#toast").classList.remove("on"), accion ? 7000 : 3000);
}

function confirmar(texto, ok = "Aceptar", peligro = false) {
  return new Promise((res) => {
    const d = $("#dlgConfirmar");
    let hecho = false;
    const fin = (v) => { if (hecho) return; hecho = true; if (d.open) d.close(); res(v); };
    $("#confTexto").textContent = texto;
    $("#confSi").textContent = ok;
    $("#confSi").style.background = peligro ? "var(--rojo)" : "";
    $("#confSi").onclick = () => fin(true);
    $("#confNo").onclick = () => fin(false);
    d.onclose = () => fin(false);
    d.showModal();
  });
}

function llenarSelect(sel, obj) {
  sel.innerHTML = Object.entries(obj).map(([k, v]) => `<option value="${k}">${k ? k + " · " : ""}${esc(v)}</option>`).join("");
}

// =====================================================================
//  Temas. Los colores de cada uno están en styles.css (sección "Temas").
//  f: fondo, h: tarjeta, a: acento (solo para la muestra del selector y la barra del navegador).
//  Si agregas uno oscuro, agrégalo también al script del <head> de index.html.
// =====================================================================
const TEMAS = [
  { id: "auto", n: "Auto" }, // sigue al celular: claro de día, oscuro si el sistema está en oscuro
  { id: "claro", n: "Claro", modo: "claro", f: "#F1F2F6", h: "#FFFFFF", a: "#4338CA" },
  { id: "oscuro", n: "Oscuro", modo: "oscuro", f: "#0B0D12", h: "#161922", a: "#A5A1FF" },
  { id: "arena", n: "Arena", modo: "claro", f: "#F4EFE6", h: "#FFFDF8", a: "#B4532A" },
  { id: "menta", n: "Menta", modo: "claro", f: "#EDF5F0", h: "#FFFFFF", a: "#0E8A62" },
  { id: "lavanda", n: "Lavanda", modo: "claro", f: "#F3F1FA", h: "#FFFFFF", a: "#6D4AE0" },
  { id: "oceano", n: "Océano", modo: "oscuro", f: "#06121B", h: "#0D1E2A", a: "#4FC3F7" },
  { id: "vino", n: "Vino", modo: "oscuro", f: "#13090D", h: "#201117", a: "#FF7AA2" },
  { id: "cielo", n: "Cielo", modo: "claro", f: "#EEF4FB", h: "#FFFFFF", a: "#1D6FD8" },
  { id: "grafito", n: "Grafito", modo: "oscuro", f: "#121212", h: "#1D1D1F", a: "#F6C344" },
  { id: "bosque", n: "Bosque", modo: "oscuro", f: "#0A140F", h: "#13211A", a: "#6EE7A8" },
  { id: "durazno", n: "Durazno", modo: "claro", f: "#FBF1EB", h: "#FFFFFF", a: "#D9480F" },
];
const oscuroSistema = matchMedia("(prefers-color-scheme: dark)");
function temaReal() {
  const t = TEMAS.some((x) => x.id === cfg.tema) ? cfg.tema : "auto";
  return TEMAS.find((x) => x.id === (t === "auto" ? (oscuroSistema.matches ? "oscuro" : "claro") : t));
}
function aplicarTema() {
  const t = temaReal(), r = document.documentElement;
  r.setAttribute("data-tema", t.id); r.setAttribute("data-modo", t.modo);
  $("#metaTema").content = t.f;
  try { localStorage.setItem("f606_tema", cfg.tema); } catch {}
  pintarTemas();
}
oscuroSistema.addEventListener("change", () => { if (cfg.tema === "auto") aplicarTema(); });
function pintarTemas() {
  $("#temas").innerHTML = TEMAS.map((t) => `<button type="button" class="tema${t.id === "auto" ? " auto" : ""}${t.id === cfg.tema ? " on" : ""}" role="radio" aria-checked="${t.id === cfg.tema}" data-t="${t.id}"
    ${t.f ? `style="--f:${t.f};--h:${t.h};--a:${t.a}"` : ""}><span class="tema-vista" aria-hidden="true"><i></i><i></i><i></i></span><b>${t.n}</b></button>`).join("");
}
$("#temas").onclick = (e) => {
  const b = e.target.closest("[data-t]"); if (!b || b.dataset.t === cfg.tema) return;
  cfg.tema = b.dataset.t; guardarTodo();
  // El cambio de colores se funde suavemente donde el navegador lo permite
  if (document.startViewTransition && !quieto.matches) document.startViewTransition(aplicarTema); else aplicarTema();
};

// =====================================================================
//  Memoria de suplidores
// =====================================================================
function aplicarMemoria(f, cl = cliente()) {
  const rnc = soloDigitos(f.rnc);
  if (!rnc) return f;
  if (!f.suplidor && sup[rnc]) f.suplidor = sup[rnc];
  const m = cl && cl.memo ? cl.memo[rnc] : null;
  if (m) { f.tipoBS = m.tipoBS || f.tipoBS; f.formaPago = m.formaPago || f.formaPago; f._destino = m.destino; f._calc = m.calc; }
  return f;
}
function recordar(f, cl) {
  const rnc = soloDigitos(f.rnc);
  if (!rnc || !cl) return;
  if (f.suplidor) sup[rnc] = f.suplidor;
  if (!cl.memo) cl.memo = {};
  cl.memo[rnc] = {
    tipoBS: f.tipoBS, formaPago: f.formaPago,
    destino: n(f.servicios) > n(f.bienes) ? "servicios" : "bienes",
    calc: n(f.propina) ? "18p" : n(f.itbis) ? "18" : "ex",
  };
}

function estadoCliente(c, per = periodo) {
  const fs = facturasDe(c.id, per);
  const rev = fs.filter(necesitaRevision).length;
  if (c.enviados && c.enviados[per]) return { k: "enviado", t: "Enviado", fs, rev };
  if (!fs.length) return { k: "vacio-e", t: "Sin facturas", fs, rev };
  if (rev) return { k: "revisar", t: `${rev} por revisar`, fs, rev };
  return { k: "listo", t: "Listo para exportar", fs, rev };
}

// =====================================================================
//  Navegación
// =====================================================================
const VISTAS = ["inicio", "clientes", "capturar", "facturas", "exportar", "ajustes"];
const CON_CLIENTE = ["capturar", "facturas"];
let vista = "inicio";

function irA() {
  let v = location.hash.slice(1);
  if (!VISTAS.includes(v)) v = "inicio";
  if (CON_CLIENTE.includes(v) && !cliente()) { v = "clientes"; if (clientes.length) toast("Primero elige un cliente"); history.replaceState(null, "", "#clientes"); }
  vista = v;
  VISTAS.forEach((x) => ($("#v-" + x).hidden = x !== v));
  $$(".nav a").forEach((a) => {
    a.classList.toggle("on", a.dataset.v === v);
    a.classList.toggle("off", CON_CLIENTE.includes(a.dataset.v) && !cliente());
  });
  document.body.classList.toggle("sin-cliente", !CON_CLIENTE.includes(v) && !(v === "exportar" && cliente()));
  $("#topTitulo").textContent = { inicio: "Inicio", ajustes: "Ajustes", clientes: "Clientes", exportar: "Exportar" }[v] || "";
  render();
  window.scrollTo(0, 0);
  animarEntrada(v);
}
window.addEventListener("hashchange", irA);

function elegirCliente(id, destino = "capturar") {
  clienteId = id;
  const c = cliente(); if (c) { c.ultimo = Date.now(); almacen.guardar("f606_clientes", clientes); } filtro = "todas"; busqueda = ""; $("#buscar").value = "";
  almacen.guardar("f606_cliente", clienteId);
  if ($("#dlgClientes").open) $("#dlgClientes").close();
  if (location.hash === "#" + destino) irA(); else location.hash = destino;
}

// Período
function pintarPeriodo() {
  const [a, m] = periodo.split("-");
  $("#perMes").textContent = MESES[+m - 1].slice(0, 3);
  $("#perAnio").textContent = a;
  $("#perInput").value = periodo;
}
function setPeriodo(p) {
  const dir = p > periodo ? 1 : -1;
  periodo = p; rango = null; almacen.guardar("f606_periodo", periodo); pintarPeriodo(); render();
  animarCambioMes(dir);
}
const sumarMes = (p, d) => { const [a, m] = p.split("-").map(Number); return mesDe(new Date(a, m - 1 + d, 1)); };
$("#perPrev").onclick = () => setPeriodo(sumarMes(periodo, -1));
$("#perNext").onclick = () => setPeriodo(sumarMes(periodo, 1));
$("#perLabel").onclick = () => { try { $("#perInput").showPicker(); } catch { $("#perInput").focus(); } };
$("#perInput").onchange = (e) => e.target.value && setPeriodo(e.target.value);

// =====================================================================
//  Render
// =====================================================================
function render() {
  const cl = cliente();
  $("#clAv").textContent = cl ? iniciales(cl.nombre) : "?";
  $("#clAv").style.cssText = cl ? vars(cl) : "";
  $("#clNombre").textContent = cl ? cl.nombre : "Elige un cliente";
  $("#clRnc").textContent = cl ? cl.rnc : "";
  const rev = cl ? facturasDe(cl.id).filter(necesitaRevision).length : 0;
  $("#navBadge").hidden = !rev; $("#navBadge").textContent = rev;
  if (vista === "inicio") renderInicio();
  if (vista === "clientes") renderClientes();
  if (vista === "capturar") renderCapturar();
  if (vista === "facturas") renderFacturas();
  if (vista === "exportar") renderExportar();
  if (vista === "ajustes") renderAjustes();
}

const IC = {
  baja: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/></svg>',
  escudo: '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
};
const ESTADO_CORTO = { enviado: "Enviado", listo: "Listo", revisar: "Por revisar", "vacio-e": "Sin facturas" };

function avisoRespaldo() {
  if (!facturas.length) return "";
  const d = cfg.respaldo ? diasDesde(cfg.respaldo) : null;
  if (d !== null && d < 7) return "";
  const txt = d === null ? "Todavía no has guardado un respaldo." : `Tu último respaldo fue hace ${d} días.`;
  return `<div class="aviso-respaldo">${IC.escudo}<span><b>${txt}</b><small>Si se pierde el celular o se borra el navegador, se pierden las facturas.</small></span><button class="btn chico sol" data-accion="respaldo">Guardar</button></div>`;
}

function renderInicio() {
  const [a, m] = periodo.split("-").map(Number);
  $("#heroMes").textContent = MESES[m - 1];
  $("#heroAnio").textContent = a;
  const limite = fechaLimite(periodo); // día 15 del mes siguiente; si cae fin de semana, el lunes
  const dias = Math.round((limite - new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 864e5);
  const est = clientes.map((c) => ({ c, e: estadoCliente(c) }));
  const env = est.filter((x) => x.e.k === "enviado").length;
  const vence = `${limite.getDate()} de ${MESES[limite.getMonth()].toLowerCase()}`;
  const plazo = dias < 0 ? `Venció el ${vence}` : dias === 0 ? "Vence hoy" : `Vence el ${vence}, faltan ${dias} día${dias === 1 ? "" : "s"}`;
  $("#pills").innerHTML = `<span class="pill ${dias >= 0 && dias <= 3 ? "alerta" : "fuerte"}">${plazo}</span>` + (clientes.length ? `<span class="pill">${env} de ${clientes.length} enviados</span>` : "");
  $("#avisoRespaldo").innerHTML = avisoRespaldo();

  const todas = clientes.reduce((acc, c) => acc.concat(facturasDe(c.id)), []);
  const totRev = est.reduce((s, x) => s + x.e.rev, 0);
  const adel = todas.reduce((s, f) => s + itbisPorAdelantar(f), 0);
  const bloque = (i, valor, texto, extra = "") => `<div class="bloque-c ${extra}" style="--c:${COLORES[i].c};--t:${COLORES[i].t}"><b>${valor}</b><small>${texto}</small></div>`;
  $("#cifras").innerHTML = bloque(1, cifra(clientes.length), "Clientes") + bloque(2, cifra(todas.length), "Facturas del mes") +
    bloque(0, cifra(totRev), "Por revisar") + bloque(3, `<small>RD$</small>${cifra(adel, true)}`, "ITBIS por adelantar", "ancho");

  if (!clientes.length) {
    $("#pila").innerHTML = `<button class="carpeta nueva" data-accion="nuevo-cliente"><span class="tab"></span><span class="cuerpo"><b>Agrega tu primer cliente</b><br><small>Cada cliente es una carpeta con su propio 606</small></span></button>`;
    $("#masCarpetas").hidden = true; return;
  }
  // Pila: atrás un enviado y algunos pendientes; adelante, abierta, la más urgente
  const orden = { revisar: 0, listo: 1, "vacio-e": 2, enviado: 3 };
  const pend = est.filter((x) => x.e.k !== "enviado").sort((x, y) => orden[x.e.k] - orden[y.e.k] || (y.c.ultimo || 0) - (x.c.ultimo || 0));
  const frente = pend[0] || est[0];
  const atras = est.filter((x) => x.e.k === "enviado").slice(0, 1).concat(pend.slice(1, 3).reverse()).filter((x) => x !== frente);
  $("#pila").innerHTML = atras.map((x, i) => carpetaHTML(x.c, x.e, i % 3)).join("") + carpetaAbierta(frente.c, frente.e, atras.length % 3);
  const resto = clientes.length - atras.length - 1;
  const vacios = est.filter((x) => x.e.k === "vacio-e").length;
  $("#masCarpetas").hidden = resto <= 0;
  $("#masCarpetas").innerHTML = `<span>${resto} carpeta${resto === 1 ? "" : "s"} más${vacios ? `, ${vacios} sin facturas` : ""}</span><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>`;
}

function carpetaHTML(c, e, variante) {
  const itbis = e.fs.reduce((s, f) => s + itbisPorAdelantar(f), 0);
  return `<button class="carpeta t${(variante || 0) + 1}" style="${vars(c)}" data-cliente="${c.id}">
    <span class="tab"></span>
    <span class="cuerpo"><span class="fila-c">
      <span><span class="nombre">${esc(c.nombre)}</span><span class="sub mono">${esc(c.rnc)}${e.fs.length ? `, ${e.fs.length} fact.` : ""}</span></span>
      <span class="der"><span class="est">${e.k === "enviado" ? "Enviado ✓" : e.t}</span>${e.fs.length ? `<span class="itb">${money(itbis)}</span>` : ""}</span>
    </span></span>
  </button>`;
}

function carpetaAbierta(c, e, variante) {
  const num = e.k === "revisar" ? `<b>${e.rev}</b><small>por revisar</small>` : e.k === "listo" ? `<b>${e.fs.length}</b><small>listas</small>` : e.k === "enviado" ? `<b>✓</b><small>enviado</small>` : `<b>0</b><small>facturas</small>`;
  const prim = e.k === "revisar" ? `<button class="prim" data-pend="${c.id}" data-tipo="revisar">Revisar ahora</button>`
    : e.k === "listo" ? `<button class="prim" data-pend="${c.id}" data-tipo="listo">${IC.baja}Descargar Excel</button>`
    : `<button class="prim" data-cliente="${c.id}">Escanear facturas</button>`;
  const seg = e.k === "revisar" || e.k === "listo" ? `<button class="seg" data-cliente="${c.id}">Escanear</button>` : "";
  return `<div class="carpeta abierta t${variante + 1}" style="${vars(c)}">
    <span class="tab"></span>
    <div class="cuerpo">
      <div class="grande"><div><div class="nombre">${esc(c.nombre)}</div><div class="sub">RNC ${esc(c.rnc)}, ${e.fs.length} factura${e.fs.length === 1 ? "" : "s"}</div></div><div class="num">${num}</div></div>
      <div class="acciones-c">${prim}${seg}</div>
    </div>
  </div>`;
}

function renderClientes() {
  $("#pieClientes").hidden = !clientes.length;
  const est = clientes.map((c) => ({ c, e: estadoCliente(c) }));
  const cuenta = { enviado: 0, listo: 0, revisar: 0, "vacio-e": 0 };
  est.forEach(({ e }) => cuenta[e.k]++);
  const tot = clientes.length || 1;
  const colores = { enviado: "var(--verde)", listo: "var(--azul)", revisar: "var(--ambar)" };
  $("#progreso").innerHTML = clientes.length ? `
    <div class="pr-txt"><span>${cuenta.enviado} de ${clientes.length} enviados</span><span>${cuenta.listo} listos</span></div>
    <div class="pr-barra">${["enviado", "listo", "revisar"].map((k) => cuenta[k] ? `<i style="width:${(cuenta[k] / tot) * 100}%;background:${colores[k]}"></i>` : "").join("")}</div>
    <div class="pr-leyenda"><span style="--c:var(--verde)">Enviados</span><span style="--c:var(--azul)">Listos</span><span style="--c:var(--ambar)">Por revisar</span><span style="--c:var(--linea)">Sin facturas</span></div>` : "";

  const q = busquedaCli.toLowerCase();
  const orden = { revisar: 0, listo: 1, "vacio-e": 2, enviado: 3 };
  const vis = est.filter(({ c }) => !q || `${c.nombre} ${c.rnc}`.toLowerCase().includes(q))
    .sort((x, y) => orden[x.e.k] - orden[y.e.k] || x.c.nombre.localeCompare(y.c.nombre));

  if (!clientes.length) {
    $("#listaClientes").innerHTML = `<div class="vacio">
      <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8"/><path d="M18 8v6M15 11h6"/></svg>
      <h3 style="margin:0">Agrega tu primer cliente</h3><p>Cada cliente lleva su propio 606, con sus facturas y sus suplidores frecuentes.</p>
      <button class="btn" data-accion="nuevo-cliente">Agregar cliente</button></div>`;
    return;
  }
  $("#listaClientes").innerHTML = vis.length ? vis.map(({ c, e }, i) => carpetaHTML(c, e, i % 3)).join("")
    : `<div class="vacio"><p>Ningún cliente coincide con “${esc(busquedaCli)}”.</p></div>`;
}

function cliHTML(c, e, marcado) {
  const itbis = e.fs.reduce((s, f) => s + itbisPorAdelantar(f), 0);
  return `<button class="cli${marcado ? " on" : ""}" data-cliente="${c.id}">
    <span class="cl-av" style="${vars(c)}">${esc(iniciales(c.nombre))}</span>
    <span style="min-width:0"><span class="nom">${esc(c.nombre)}</span><span class="sub">${esc(c.rnc)}${e.fs.length ? `, ${e.fs.length} factura${e.fs.length === 1 ? "" : "s"}` : ""}</span></span>
    <span class="der"><b>${e.fs.length ? money(itbis) : ""}</b><span class="estado ${e.k}">${e.t}</span></span>
  </button>`;
}

function renderCapturar() {
  const cl = cliente(); const fs = facturasDe(cl.id);
  const t = fs.reduce((a, f) => { a.i += n(f.itbis); a.ad += itbisPorAdelantar(f); return a; }, { i: 0, ad: 0 });
  const e = estadoCliente(cl);
  $("#capCab").className = "carpeta det-cli";
  $("#capCab").style.cssText = vars(cl);
  $("#capCab").innerHTML = `<span class="tab"></span><span class="cuerpo"><span><span class="nombre">${esc(cl.nombre)}</span><span class="sub mono">RNC ${esc(cl.rnc)} · ${mesNombre(periodo)}</span></span>
    <span class="estado">${e.k === "revisar" ? `${e.rev} por revisar` : ESTADO_CORTO[e.k]}</span></span>`;
  $("#capCifras").innerHTML = `<div class="cifra"><b>${cifra(fs.length)}</b><small>facturas</small></div>
    <div class="cifra"><b>${cifra(t.i, true)}</b><small>ITBIS facturado</small></div>
    <div class="cifra"><b>${cifra(t.ad, true)}</b><small>ITBIS por adelantar</small></div>`;

  const rev = fs.filter(necesitaRevision);
  const ult = [...fs].sort((a, b) => (b.creada || 0) - (a.creada || 0)).slice(0, 5);
  $("#bandeja").innerHTML = rev.length ? `
    <button class="aviso-rev" data-accion="revisar-todo">
      <span class="punto">${rev.length}</span>
      <span><b>Revisar ${rev.length === 1 ? "la factura marcada" : `las ${rev.length} facturas marcadas`}</b><small>Una tras otra, con “Guardar y siguiente”.</small></span>
    </button>` : "";
  $("#ultimas").innerHTML = ult.length ? `<div class="bloque"><div class="bloque-cab"><h2>Últimas agregadas</h2><a href="#facturas" class="mini-link">Ver todas</a></div><div class="filas">${ult.map(filaHTML).join("")}</div></div>` : "";
}

const TINTES = ["#FDF0C4", "#DCE4FF", "#D5F2E3", "#FFE0D5", "#D8F0FD", "#E8E0FF", "#FDDDEA", "#E3E8EE"];
const TINTA_TINTE = ["#5A4300", "#23397F", "#145234", "#7A2E12", "#0F4766", "#3F2C85", "#7A1E45", "#36404D"];
function tinte(s) { let h = 0; for (const ch of String(s || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const i = h % TINTES.length; return `background:${TINTES[i]};color:${TINTA_TINTE[i]}`; }
function filaHTML(f) {
  const av = avisosDe(f).length;
  const tc = tipoComprobante(f.ncf);
  return `<button class="fila" data-id="${f.id}">
    <span class="av${av ? " warn" : ""}" style="${tinte(f.rnc || f.suplidor)}">${esc(iniciales(f.suplidor || "?"))}</span>
    <span style="min-width:0">
      <span class="nom">${esc(f.suplidor || (f.rnc ? "RNC " + f.rnc : "Sin suplidor"))}</span>
      <span class="det"><code>${esc(f.ncf || "sin e-NCF")}</code>${tc && !tc.papel ? `<span class="etq tipo">${esc(tc.nombre)}</span>` : ""}${f.itbisEstimado ? `<span class="etq est">ITBIS estimado</span>` : ""}</span>
    </span>
    <span class="col-fecha">${fechaCorta(f.fecha)}</span>
    <span class="col-tipo">${esc(f.tipoBS)} ${esc(TIPOS_BS[f.tipoBS] || "")}</span>
    <span class="col-itbis">${money(f.itbis)}</span>
    <span class="mto">${money(totalFactura(f))}<small>ITBIS ${money(f.itbis)}</small></span>
  </button>`;
}

function renderFacturas() {
  const fs = facturasDe(clienteId);
  const cuenta = { todas: fs.length, avisos: 0, estimado: 0, QR: 0, OCR: 0, Manual: 0 };
  fs.forEach((f) => { cuenta[f.origen]++; if (necesitaRevision(f)) cuenta.avisos++; if (f.itbisEstimado) cuenta.estimado++; });
  $$("#chips .chip").forEach((c) => {
    const base = { todas: "Todas", avisos: "Por revisar", estimado: "ITBIS estimado", QR: "QR", OCR: "Texto", Manual: "A mano" }[c.dataset.f];
    c.innerHTML = `${base}<span class="n"> ${cuenta[c.dataset.f]}</span>`;
    c.classList.toggle("on", c.dataset.f === filtro);
    c.hidden = c.dataset.f === "estimado" && !cuenta.estimado && filtro !== "estimado";
  });
  const q = busqueda.toLowerCase();
  const vis = fs.filter((f) => {
    if (filtro === "avisos" && !necesitaRevision(f)) return false;
    if (filtro === "estimado" && !f.itbisEstimado) return false;
    if (["QR", "OCR", "Manual"].includes(filtro) && f.origen !== filtro) return false;
    return !q || `${f.suplidor} ${f.rnc} ${f.ncf}`.toLowerCase().includes(q);
  }).sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));

  $(".tabla-cab").style.visibility = vis.length ? "" : "hidden";
  if (!fs.length) {
    $("#listaFacturas").innerHTML = `<div class="vacio"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h4"/></svg>
      <h3 style="margin:0">Sin facturas en ${mesNombre(periodo)}</h3><p>Escanéalas o súbelas desde Escanear.</p><a class="btn" href="#capturar">Ir a Escanear</a></div>`;
    $("#pieLista").innerHTML = ""; return;
  }
  if (!vis.length) { $("#listaFacturas").innerHTML = `<div class="vacio"><p>Nada coincide con la búsqueda o el filtro.</p></div>`; $("#pieLista").innerHTML = ""; return; }

  const grupos = {};
  vis.forEach((f) => { const k = f.fecha || ""; (grupos[k] = grupos[k] || []).push(f); });
  $("#listaFacturas").innerHTML = `<div class="filas">${Object.entries(grupos).map(([fe, g]) =>
    `<div class="sep-fecha">${fe ? fechaCorta(fe) : "Sin fecha"}</div>${g.map(filaHTML).join("")}`).join("")}</div>`;
  const sum = vis.reduce((a, f) => { a.i += n(f.itbis); a.t += totalFactura(f); return a; }, { i: 0, t: 0 });
  $("#pieLista").innerHTML = `<div><small>Facturas</small><b>${vis.length}</b></div><div><small>ITBIS</small><b>${money(sum.i)}</b></div><div><small>Total</small><b>${money(sum.t)}</b></div>`;
}

// ---------- Período de exportación ----------
const rangoAct = () => rango || { d: periodo, h: periodo };
function mesesRango() { const { d, h } = rangoAct(); const out = []; for (let p = d; p <= h && out.length < 60; p = sumarMes(p, 1)) out.push(p); return out; }
const unMes = () => { const { d, h } = rangoAct(); return d === h; };
const mesCorto = (p) => { const [a, m] = p.split("-"); return `${MESES[+m - 1].slice(0, 3).toLowerCase()} ${a}`; };
const ordenFecha = (a, b) => a.periodo.localeCompare(b.periodo) || (a.fecha || "").localeCompare(b.fecha || "") || (a.creada || 0) - (b.creada || 0);
function facturasRango(cid) {
  const meses = new Set(mesesRango());
  return facturas.filter((f) => f.clienteId === cid && meses.has(f.periodo)).sort(ordenFecha);
}
function pintarRango() {
  const { d, h } = rangoAct();
  const mesHoy = mesDe(hoy);
  const usados = facturas.map((f) => f.periodo).filter(Boolean).sort();
  let ini = sumarMes(mesHoy, -24); if (usados[0] && usados[0] < ini) ini = usados[0];
  let fin = mesHoy; [periodo, h].forEach((p) => { if (p > fin) fin = p; });
  const opciones = []; for (let p = fin; p >= ini; p = sumarMes(p, -1)) opciones.push(p);
  const html = opciones.map((p) => `<option value="${p}">${MESES[+p.slice(5) - 1].slice(0, 3)} ${p.slice(0, 4)}</option>`).join("");
  $("#expDesde").innerHTML = html; $("#expHasta").innerHTML = html; $("#expMes").innerHTML = html;
  $("#expDesde").value = d; $("#expHasta").value = h; $("#expMes").value = h;
  // Un solo mes: el Excel de cada cliente lleva solo las facturas de ese mes. Varios meses: una hoja por mes.
  const varios = modoVarios || d !== h;
  $$("#segModoRango button").forEach((b) => { const on = (b.dataset.m === "varios") === varios; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
  $("#campoUnMes").hidden = varios; $("#campoVarios").hidden = !varios;
  const mesAnt = sumarMes(mesDe(hoy), -1);
  $$("#rangoRapido .chip").forEach((c) => {
    c.hidden = !varios && c.hasAttribute("data-varios");
    c.classList.toggle("on", !varios && ((c.dataset.r === "actual" && d === periodo) || (c.dataset.r === "anterior" && d === mesAnt && d !== periodo)));
  });
}
let modoVarios = false;
$("#segModoRango").onclick = (e) => {
  const b = e.target.closest("[data-m]"); if (!b) return;
  const { h } = rangoAct();
  modoVarios = b.dataset.m === "varios";
  if (!modoVarios) setRango(h, h); else renderExportar();
};
$("#expMes").onchange = (e) => setRango(e.target.value, e.target.value);
function setRango(d, h) {
  if (d > h) [d, h] = [h, d];
  rango = d === periodo && h === periodo ? null : { d, h };
  renderExportar();
}
$("#expDesde").onchange = () => setRango($("#expDesde").value, $("#expHasta").value);
$("#expHasta").onchange = () => setRango($("#expDesde").value, $("#expHasta").value);
$("#rangoRapido").onclick = (e) => {
  const b = e.target.closest("[data-r]"); if (!b) return;
  modoVarios = b.hasAttribute("data-varios");
  const mesHoy = mesDe(hoy), anio = hoy.getFullYear();
  const r = { actual: [periodo, periodo], anterior: [sumarMes(mesHoy, -1), sumarMes(mesHoy, -1)], tres: [sumarMes(mesHoy, -2), mesHoy],
    anio: [`${anio}-01`, mesHoy], pasado: [`${anio - 1}-01`, `${anio - 1}-12`] }[b.dataset.r];
  setRango(r[0], r[1]);
};

function renderExportar() {
  const { d, h } = rangoAct(), uno = unMes();
  pintarRango();
  $("#expTitulo").textContent = uno ? `606 de ${mesNombre(d)}` : `Del ${mesCorto(d)} al ${mesCorto(h)}`;
  $("#rangoTxt").textContent = uno ? `Solo ${mesNombre(d)}` : `${mesCorto(d)} a ${mesCorto(h)}`;
  if (rango) $("#rangoCard").open = true;

  // Todos los clientes
  const conFact = clientes.filter((c) => facturasRango(c.id).length);
  $("#listaExcel").innerHTML = `<div class="tr-cab tr-exp" aria-hidden="true"><span>Cliente</span><span>Facturas</span><span>Compras</span><span>ITBIS</span><span></span></div>` + clientes.map((c) => {
    const fsR = facturasRango(c.id), revR = fsR.filter(necesitaRevision).length;
    const e = uno ? estadoCliente(c, d) : { fs: fsR, rev: revR, k: !fsR.length ? "vacio-e" : revR ? "revisar" : "listo" };
    const etiqueta = e.rev ? `${e.rev} por revisar` : uno ? ESTADO_CORTO[e.k] : e.fs.length ? (() => { const k = new Set(e.fs.map((f) => f.periodo)).size; return `Completo, ${k} ${k === 1 ? "mes" : "meses"}`; })() : "Sin facturas";
    const compras = e.fs.reduce((s, f) => s + n(f.servicios) + n(f.bienes), 0), itb = e.fs.reduce((s, f) => s + n(f.itbis), 0);
    return `<div class="tr-exp${c.id === clienteId ? " actual" : ""}">
      <button class="td-nom" data-elegir="${c.id}"><span class="cl-av" style="${vars(c)}">${esc(iniciales(c.nombre))}</span><span class="x-txt"><b>${esc(c.nombre)}</b><small class="${e.rev ? "txt-ambar" : ""}">${etiqueta}</small></span></button>
      <span class="td-info"><span><b>${e.fs.length}</b><small> fact.</small></span><span><small>Compras </small><b>${money(compras)}</b></span><span><small>ITBIS </small><b>${money(itb)}</b></span></span>
      <button class="btn excel chico" data-xlsx="${c.id}" ${e.fs.length ? "" : "disabled"} aria-label="Descargar Excel de ${esc(c.nombre)}">${IC.baja}Excel</button>
    </div>`;
  }).join("");
  $("#bloqueTodos").hidden = !clientes.length;
  $("#btnXlsxTodos").hidden = conFact.length < 2;
  $("#btnXlsxTodos").innerHTML = `${IC.baja}Descargar los ${conFact.length} Excel`;

  // Cliente elegido
  const cl = cliente();
  $("#expCliente").hidden = !cl;
  $("#expSinCliente").hidden = !!cl || !clientes.length;
  if (!cl) return;
  const fsC = facturasRango(cl.id);
  const rev = fsC.filter(necesitaRevision).length;
  $("#expHero").style.cssText = vars(cl);
  $("#expHeroTab").textContent = cl.nombre;
  $("#expResumen").textContent = `RNC ${cl.rnc} · ${fsC.length} factura${fsC.length === 1 ? "" : "s"} · ITBIS ${money(fsC.reduce((s, f) => s + n(f.itbis), 0))}`;

  // Casillas que faltan para que no se pierdan datos al pegar
  const act = casillasActivas();
  const faltan = [...new Set(fsC.flatMap(casillasNecesarias))].filter((c) => !act.has(c)).sort((a, b) => a - b);
  const items = [
    cl.rnc ? null : { ok: false, t: "Falta el RNC del cliente", s: `<a href="#" data-accion="editar-cliente">Agregarlo</a>` },
    fsC.length ? null : { ok: false, t: "No hay facturas en este período", s: `<a href="#capturar">Escanear facturas</a>. Si no tuvo compras, el 606 se envía en cero: Oficina Virtual → Declaraciones en cero.` },
    fsC.length > MAX_REGISTROS ? { ok: false, t: `Son ${fsC.length} facturas: la herramienta acepta hasta ${MAX_REGISTROS.toLocaleString("es-DO")} por envío` } : null,
    rev ? { ok: false, t: `${rev} factura${rev === 1 ? "" : "s"} por revisar`, s: `<a href="#" data-accion="revisar-todo">Revisarlas ahora</a>` } : null,
    faltan.length ? { ok: false, t: `Hay datos en las casillas ${faltan.join(", ")}, pero no se pegan`, s: `<a href="#" data-accion="activar-casillas" data-cas="${faltan.join(",")}">Incluirlas en el Excel</a>` } : null,
  ].filter(Boolean);
  if (!items.length) items.push({ ok: true, t: "Todo listo: las facturas están completas" });
  $("#checklist").innerHTML = items.map((i) => `<li class="${i.ok ? "ok" : "mal"}"><span class="ic">${i.ok ? "✓" : "!"}</span><span>${esc(i.t)}${i.s ? `<small>${i.s}</small>` : ""}</span></li>`).join("");
  pintarCasillas();

  // Guía de pegado con el rango exacto
  const porMes = new Set(fsC.map((f) => f.periodo)).size;
  $("#pRnc").textContent = cl.rnc || "—";
  $("#pPer").textContent = d.replace("-", "");
  $("#pCant").textContent = uno ? fsC.length : "—";
  $("#pRango").textContent = rangoPegado(uno ? fsC.length : 1);
  $("#pRango2").textContent = rangoPegado(uno ? fsC.length : 1);
  pintarMiniHoja(cl, uno ? fsC.length : 0);
  $("#notaRango").hidden = uno;
  $("#notaRango").textContent = `Elegiste varios meses: el Excel trae una hoja por mes (${porMes} con facturas), cada una con su rango amarillo. La herramienta de la DGII es de un mes a la vez.`;
  ["#btnCopiarCab", "#btnCopiar", "#btnTxt", "#btnEnviado"].forEach((id) => ($(id).disabled = !uno));
  $("#btnXlsx").innerHTML = `${IC.baja}${uno ? "Descargar Excel" : "Descargar Excel (una hoja por mes)"}`;
  $("#btnXlsx").disabled = !fsC.length;
  const env = cl.enviados ? cl.enviados[d] : null;
  $("#estadoTxt").textContent = env ? `Enviado el ${new Date(env).toLocaleDateString("es-DO")}` : "Para llevar el control en el panel de clientes";
  $("#btnEnviadoTxt").textContent = env ? "Quitar marca de enviado" : "Marcar como enviado a la DGII";
}

// Dibujo de la hoja: dónde va cada cosa
function pintarMiniHoja(cl, filas) {
  const cols = ["", "A", "B", "C", "D", "…", "Z"];
  const fila = (num, celdas, cls = "") => `<div class="mh-fila ${cls}"><span class="mh-n">${num}</span>${celdas.map((c) => `<span class="${c.cls || ""}">${esc(c.t || "")}</span>`).join("")}</div>`;
  const vacia = (k) => Array.from({ length: k }, () => ({}));
  const datos = Math.min(Math.max(filas, 1), 3);
  $("#miniHoja").innerHTML =
    `<div class="mh-fila mh-letras">${cols.map((c) => `<span>${c}</span>`).join("")}</div>` +
    fila(4, [{}, { t: "RNC" }, { t: cl.rnc, cls: "cab" }, ...vacia(3)]) +
    fila(5, [{}, { t: "Período" }, { t: rangoAct().d.replace("-", ""), cls: "cab" }, ...vacia(3)]) +
    fila(6, [{}, { t: "Cantidad" }, { t: filas ? String(filas) : "", cls: "cab" }, ...vacia(3)]) +
    `<div class="mh-sep">⋮</div>` +
    fila(11, [{}, { t: "RNC" }, { t: "Tipo" }, { t: "Bienes…" }, { t: "" }, { t: "Pago" }], "mh-tit") +
    Array.from({ length: datos }, (_, i) => fila(12 + i, [{}, { t: "■", cls: "dato" }, { t: "■", cls: "dato" }, { t: "■", cls: "dato" }, { t: "■", cls: "dato" }, { t: "■", cls: "dato" }])).join("") +
    (filas > 3 ? `<div class="mh-sep">⋮ hasta la fila ${11 + filas}</div>` : "");
}

function renderAjustes() {
  aplicarTema();
  const cl = cliente();
  $("#btnEditarCliente").hidden = !cl;
  $("#ajCliente").textContent = cl ? `${cl.nombre} (${cl.rnc})` : "";
  const ns = Object.keys(sup).length;
  $("#ajSuplidores").textContent = ns ? `${ns} guardado${ns === 1 ? "" : "s"}: añade, corrige o pega una lista` : "Añade los tuyos o pega una lista desde Excel";
  $("#ajRespaldo").textContent = cfg.respaldo ? `Último: ${new Date(cfg.respaldo).toLocaleDateString("es-DO")} (hace ${diasDesde(cfg.respaldo)} días)` : "Todavía no has guardado ninguno";
  $("#chkOcrQR").checked = cfg.ocrConQR !== false;
  pintarSeguridad();
  pintarAlmacenamiento();
}
async function pintarAlmacenamiento() {
  let txt = DB.activo ? "Base de datos del navegador" : "Almacenamiento básico (5 MB)";
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      txt += ` · ${(e.usage / 1048576).toFixed(1)} MB usados`;
    }
    if (navigator.storage && navigator.storage.persisted) txt += (await navigator.storage.persisted()) ? " · Protegido: el navegador no lo borra" : " · Sin protección: instala la app";
  } catch {}
  $("#ajAlmacen").textContent = `${facturas.length} facturas · ${txt}`;
}

// Delegación de clics
document.addEventListener("click", (e) => {
  const eleg = e.target.closest("[data-elegir]");
  if (eleg) { clienteId = eleg.dataset.elegir; almacen.guardar("f606_cliente", clienteId); render(); $("#expHero").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  const cli = e.target.closest("[data-cliente]");
  if (cli) { const d = destinoSelector || ($("#dlgClientes").open && (CON_CLIENTE.includes(vista) || vista === "exportar") ? vista : "capturar"); destinoSelector = null; return elegirCliente(cli.dataset.cliente, d); }
  const pend = e.target.closest("[data-pend]");
  if (pend) {
    const id = pend.dataset.pend;
    if (pend.dataset.tipo === "revisar") { elegirCliente(id); iniciarRevision(facturasDe(id).filter(necesitaRevision).map((f) => f.id)); }
    else elegirCliente(id, "exportar");
    return;
  }
  const fila = e.target.closest(".fila[data-id]");
  if (fila) return abrirFactura(fila.dataset.id);
  const accEl = e.target.closest("[data-accion]"); const acc = accEl ? accEl.dataset.accion : null;
  if (!acc) return;
  e.preventDefault();
  if (acc === "nuevo-cliente") abrirCliente(null);
  if (acc === "editar-cliente") abrirCliente(clienteId);
  if (acc === "revisar-todo") iniciarRevision((vista === "exportar" ? facturasRango(clienteId) : facturasDe(clienteId)).filter(necesitaRevision).map((f) => f.id));
  if (acc === "respaldo") guardarRespaldo();
  if (acc === "activar-casillas") {
    const act = casillasActivas(); accEl.dataset.cas.split(",").forEach((c) => act.add(+c));
    cfg.casillas = [...act].sort((a, b) => a - b); guardarTodo(); renderExportar(); toast("Casillas incluidas en el Excel");
  }
});
$("#chips").onclick = (e) => { const c = e.target.closest(".chip"); if (c) { filtro = c.dataset.f; renderFacturas(); } };
$("#buscar").oninput = (e) => { busqueda = e.target.value; renderFacturas(); };
$("#buscarCliente").oninput = (e) => { busquedaCli = e.target.value; renderClientes(); };

// =====================================================================
//  Clientes: selector, crear, editar
// =====================================================================
function pintarSelector() {
  const q = $("#buscarSel").value.toLowerCase();
  $("#selClientes").innerHTML = clientes.filter((c) => !q || `${c.nombre} ${c.rnc}`.toLowerCase().includes(q))
    .sort((a, b) => a.nombre.localeCompare(b.nombre)).map((c) => cliHTML(c, estadoCliente(c), c.id === clienteId)).join("")
    || `<p class="nota">No hay clientes que coincidan.</p>`;
}
$("#dlgClientes").addEventListener("close", () => setTimeout(() => (destinoSelector = null), 0));
$("#clienteBtn").onclick = () => { $("#buscarSel").value = ""; pintarSelector(); $("#dlgClientes").showModal(); };
$("#buscarSel").oninput = pintarSelector;
$("#verTodos").onclick = () => $("#dlgClientes").close();
$("#dlgClientes").addEventListener("click", (e) => { if (e.target === $("#dlgClientes")) $("#dlgClientes").close(); });
$("#expCambiar").onclick = () => $("#clienteBtn").click();

const frmC = $("#frmCliente");
llenarSelect(frmC.tipo, TIPOS_BS); llenarSelect(frmC.pago, FORMAS_PAGO);
let editCliente = null, destinoSelector = null;
// 12 colores + uno propio: el último cuadro abre el selector de color del teléfono o la PC
const ICONO_PROPIO = `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>`;
$("#swatches").innerHTML = COLORES.map((k, i) => `<label title="${k.n}"><input type="radio" name="color" value="${i}" aria-label="${k.n}"><span style="--c:${k.c}"></span></label>`).join("") +
  `<label class="sw-propio" title="Otro color"><input type="radio" name="color" value="propio" aria-label="Otro color"><span style="--c:var(--suave)">${ICONO_PROPIO}</span><input type="color" id="colorPropio" value="#7C3AED" aria-label="Elegir cualquier color"></label>`;
function pintarPropio(span, hex) { span.style.setProperty("--c", hex); span.classList.add("lleno"); }
$("#colorPropio").addEventListener("input", (e) => {
  $("#swatches input[value=propio]").checked = true;
  pintarPropio($(".sw-propio span"), e.target.value);
});
function marcarColor(c) {
  const propio = c.color === "propio" && HEX.test(c.colorPropio || "");
  $$("#swatches input[name=color]").forEach((r) => (r.checked = propio ? r.value === "propio" : +r.value === (Number.isInteger(c.color) ? c.color : 0) % COLORES.length));
  const sp = $(".sw-propio span");
  if (propio) { $("#colorPropio").value = c.colorPropio; pintarPropio(sp, c.colorPropio); }
  else { sp.style.setProperty("--c", "var(--suave)"); sp.classList.remove("lleno"); }
}
function colorElegido() {
  const v = ($("#swatches input[name=color]:checked") || {}).value || "0";
  return v === "propio" ? { color: "propio", colorPropio: $("#colorPropio").value } : { color: +v };
}
function abrirCliente(id) {
  editCliente = id ? clientes.find((c) => c.id === id) : null;
  const c = editCliente || nuevoCliente();
  marcarColor(c);
  ["nombre", "rnc", "tipo", "pago", "destino"].forEach((k) => (frmC[k].value = c[k] || ""));
  $("#tituloCliente").textContent = editCliente ? "Editar cliente" : "Nuevo cliente";
  $("#btnBorrarCliente").hidden = !editCliente;
  $("[data-ce=rnc]").textContent = "";
  $("#dlgCliente").showModal();
  setTimeout(() => frmC.nombre.focus(), 50);
}
$("#btnNuevoCliente").onclick = () => abrirCliente(null);
$("#btnCancelarCliente").onclick = () => $("#dlgCliente").close();
frmC.onsubmit = (e) => {
  e.preventDefault();
  const rnc = soloDigitos(frmC.rnc.value);
  if (!(rnc.length === 9 || rnc.length === 11)) { $("[data-ce=rnc]").textContent = "El RNC lleva 9 dígitos y la cédula 11."; return; }
  if (clientes.some((c) => c.rnc === rnc && c !== editCliente)) { $("[data-ce=rnc]").textContent = "Ya tienes un cliente con ese RNC."; return; }
  const datos = { nombre: frmC.nombre.value.trim(), rnc, tipo: frmC.tipo.value, pago: frmC.pago.value, destino: frmC.destino.value, ...colorElegido(), modificado: Date.now() };
  if (editCliente) Object.assign(editCliente, datos);
  else { const c = nuevoCliente(datos); clientes.push(c); clienteId = c.id; }
  guardarTodo(); $("#dlgCliente").close();
  toast(editCliente ? "Cliente actualizado" : "Cliente agregado");
  if (!editCliente) elegirCliente(clienteId); else render();
};
// ---------- Colores de las carpetas de todos los clientes (se guardan al tocar) ----------
function filaColor(c) {
  const k = colorDe(c), propio = c.color === "propio";
  return `<div class="col-fila" data-cli="${c.id}">
    <div class="col-cab"><span class="mini-carpeta" style="${vars(c)}"><i></i><b>${esc(iniciales(c.nombre))}</b></span><span class="col-nom">${esc(c.nombre)}</span></div>
    <div class="col-sw">${COLORES.map((x, i) => `<button type="button" class="sw${!propio && colorDe(c) === x ? " on" : ""}" data-col="${i}" style="--c:${x.c}" aria-label="${x.n}" title="${x.n}"></button>`).join("")}
      <label class="sw sw-mas${propio ? " on" : ""}" style="--c:${propio ? k.c : "var(--suave)"}" title="Otro color">${propio ? "" : ICONO_PROPIO}<input type="color" value="${propio ? k.c : "#7C3AED"}" aria-label="Elegir cualquier color para ${esc(c.nombre)}"></label></div>
  </div>`;
}
function pintarColores() {
  $("#listaColores").innerHTML = [...clientes].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")).map(filaColor).join("")
    || `<p class="nota">Todavía no hay clientes.</p>`;
}
function cambiarColor(fila, datos) {
  const c = clientes.find((x) => x.id === fila.dataset.cli); if (!c) return;
  Object.assign(c, datos, { modificado: Date.now() });
  if (datos.color !== "propio") delete c.colorPropio;
  guardarTodo();
  const nueva = document.createElement("div"); nueva.innerHTML = filaColor(c);
  fila.replaceWith(nueva.firstElementChild);
  render();
}
function abrirColores() { pintarColores(); $("#dlgColores").showModal(); }
$("#btnColores").onclick = abrirColores;
$("#btnColoresV").onclick = abrirColores;
$("#btnCerrarColores").onclick = () => $("#dlgColores").close();
$("#dlgColores").addEventListener("click", (e) => {
  if (e.target === $("#dlgColores")) return $("#dlgColores").close();
  const b = e.target.closest("[data-col]"); if (b) cambiarColor(b.closest(".col-fila"), { color: +b.dataset.col });
});
// Mientras se mueve el selector solo se ve; al soltarlo se guarda
$("#dlgColores").addEventListener("input", (e) => {
  if (e.target.type !== "color") return;
  const f = e.target.closest(".col-fila"), lab = e.target.parentElement;
  lab.style.setProperty("--c", e.target.value); lab.classList.add("on"); lab.querySelector("svg") && lab.querySelector("svg").remove();
  const m = f.querySelector(".mini-carpeta"); m.style.setProperty("--c", e.target.value); m.style.setProperty("--t", textoSobre(e.target.value));
});
$("#dlgColores").addEventListener("change", (e) => {
  if (e.target.type === "color") cambiarColor(e.target.closest(".col-fila"), { color: "propio", colorPropio: e.target.value });
});

// ---------- Quitar clientes: se eligen, se ve qué se pierde, se confirma y se puede deshacer ----------
const frmQ = $("#frmQuitarCli");
function abrirQuitar(preId = null) {
  frmQ.reset();
  $("#quitarIntro").textContent = preId ? "Revisa lo que se va a quitar." : "Marca los clientes que ya no llevas.";
  $("#quitarLista").innerHTML = [...clientes].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")).map((c) => {
    const nf = facturas.filter((f) => f.clienteId === c.id).length;
    return `<label class="q-item"><input type="checkbox" value="${c.id}"${c.id === preId ? " checked" : ""}>
      <span class="cl-av" style="${vars(c)}">${esc(iniciales(c.nombre))}</span>
      <span class="q-txt"><b>${esc(c.nombre)}</b><small class="mono">${esc(c.rnc)} · ${nf ? `${nf} factura${nf === 1 ? "" : "s"}` : "sin facturas"}</small></span>
      <span class="q-check" aria-hidden="true"></span></label>`;
  }).join("") || `<p class="nota">No hay clientes.</p>`;
  resumenQuitar();
  $("#dlgQuitarCli").showModal();
}
function marcadosQuitar() { return $$("#quitarLista input:checked").map((i) => clientes.find((c) => c.id === i.value)).filter(Boolean); }
function resumenQuitar() {
  const cs = marcadosQuitar(), ids = new Set(cs.map((c) => c.id));
  const fs = facturas.filter((f) => ids.has(f.clienteId)), meses = new Set(fs.map((f) => f.periodo)).size;
  const r = $("#quitarResumen"), pedir = fs.length > 0;
  r.hidden = !cs.length;
  r.innerHTML = cs.length ? `Se quita${cs.length === 1 ? "" : "n"} <b>${cs.length} cliente${cs.length === 1 ? "" : "s"}</b>${fs.length ? ` con <b>${fs.length} factura${fs.length === 1 ? "" : "s"}</b> de ${meses} mes${meses === 1 ? "" : "es"}` : ", sin facturas"}. Podrás deshacerlo unos segundos; después solo se recupera con un respaldo.` : "";
  $("#quitarConfirma").hidden = !pedir;
  const escrito = frmQ.conf.value.trim().toUpperCase() === "BORRAR";
  $("#quitarOk").disabled = !cs.length || (pedir && !escrito);
  $("#quitarOk").textContent = cs.length > 1 ? `Quitar ${cs.length}` : "Quitar";
}
$("#quitarLista").addEventListener("change", resumenQuitar);
frmQ.conf.addEventListener("input", resumenQuitar);
$("#quitarCancelar").onclick = () => $("#dlgQuitarCli").close();
$("#quitarRespaldo").onclick = () => guardarRespaldo();
frmQ.addEventListener("submit", (e) => {
  e.preventDefault();
  if ($("#quitarOk").disabled) return;
  const cs = marcadosQuitar(); if (!cs.length) return;
  const ids = new Set(cs.map((c) => c.id));
  const orden = new Map(clientes.map((c, i) => [c.id, i]));
  const fq = facturas.filter((f) => ids.has(f.clienteId)), ahora = Date.now();
  const actual = clienteId;
  clientes = clientes.filter((c) => !ids.has(c.id));
  facturas = facturas.filter((f) => !ids.has(f.clienteId));
  fq.forEach((f) => (borradas[f.id] = ahora));
  if (ids.has(clienteId)) clienteId = null;
  guardarTodo();
  $("#dlgQuitarCli").close(); if ($("#dlgCliente").open) $("#dlgCliente").close();
  if (CON_CLIENTE.includes(vista) && !clienteId) location.hash = "clientes";
  render();
  toast(cs.length === 1 ? `${cs[0].nombre} quitado` : `${cs.length} clientes quitados`, { texto: "Deshacer", fn: () => {
    clientes = clientes.concat(cs).sort((a, b) => (orden.get(a.id) ?? 1e9) - (orden.get(b.id) ?? 1e9));
    facturas = facturas.concat(fq); fq.forEach((f) => delete borradas[f.id]);
    if (!clienteId && ids.has(actual)) clienteId = actual;
    guardarTodo(); render(); toast("Listo, se deshizo");
  } });
});
$("#btnBorrarCliente").onclick = () => { if (editCliente) abrirQuitar(editCliente.id); };
$("#btnQuitarClientes").onclick = () => abrirQuitar();
$("#btnQuitarClientesV").onclick = () => abrirQuitar();

// =====================================================================
//  Captura: lectura de archivos (QR → texto → manual)
// =====================================================================
function nuevaFactura(extra = {}) {
  const cl = cliente();
  return Object.assign({
    id: uid(), clienteId, periodo, creada: Date.now(), origen: "Manual", suplidor: "", rnc: "", tipoId: "1",
    tipoBS: (cl && cl.tipo) || "02", ncf: "", ncfMod: "", fecha: "", fechaPago: "", total: 0,
    servicios: 0, bienes: 0, itbis: 0, itbisRet: 0, itbisProp: 0, itbisCosto: 0, itbisPerc: 0,
    tipoRetIsr: "", retIsr: 0, isrPerc: 0, isc: 0, otros: 0, propina: 0, formaPago: (cl && cl.pago) || "01", notas: "", qrUrl: "",
    rncComprador: "", itbisEstimado: false,
  }, extra);
}

function desdeLectura(d, archivo) {
  const cl = cliente();
  const rnc = soloDigitos(d.rnc);
  const f = aplicarMemoria(nuevaFactura({
    // El nombre guardado del suplidor manda sobre lo que adivina el lector de texto
    origen: d.origen, suplidor: sup[rnc] || d.suplidor || "", rnc, tipoId: rnc.length === 11 ? "2" : "1",
    ncf: d.ncf || "", ncfMod: d.ncfMod || "", fecha: d.fecha || "", total: n(d.total),
    itbis: n(d.itbis), propina: n(d.propina), itbisRet: n(d.itbisRet), qrUrl: d.qrUrl || "",
    rncComprador: soloDigitos(d.rncComprador),
  }), cl);
  const destino = f._destino || cl.destino;
  if (d.origen === "QR" && f.total) {
    if (d.itbisEstimado === false) Object.assign(f, desgloseConItbis(f.total, d.itbis, d.propina, destino));
    else Object.assign(f, desglose(f.total, f._calc || "18", destino), { itbisEstimado: true });
  } else if (d.subtotal) f[destino] = n(d.subtotal);
  if (archivo) f.notas = `Archivo: ${archivo}`;
  return f;
}
const limpiar = (f) => { const c = { ...f, modificada: Date.now() }; delete c._destino; delete c._calc; delete c._texto; return c; };

function itemCola(texto) {
  const item = document.createElement("div");
  item.className = "item";
  item.innerHTML = `<span></span><div class="barra"><i></i></div>`;
  item.querySelector("span").textContent = texto;
  $("#cola").appendChild(item);
  return {
    texto: (t) => (item.querySelector("span").textContent = t),
    progreso: (p) => (item.querySelector("i").style.width = Math.round(p * 100) + "%"),
    quitar: () => item.remove(),
  };
}

async function leerArchivo(file, it) {
  let canvas, textoPDF = "";
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) ({ canvas, texto: textoPDF } = await pdfACanvasYTexto(file));
  else canvas = await imagenACanvas(file);
  const rncCli = cliente() ? cliente().rnc : "";
  const qr = await buscarQR(canvas);
  const dq = qr && interpretarQR(qr);
  let texto = textoPDF;
  if (dq) {
    // El QR no trae el ITBIS: se busca en el texto del PDF o, si se permite, con OCR de la foto
    if (texto.replace(/\s/g, "").length < 40 && cfg.ocrConQR !== false) {
      it.texto(`Leyendo el ITBIS de ${file.name}…`);
      try { texto = await ocr(canvas, it.progreso); } catch { texto = ""; }
    }
    const dt = texto ? extraerDeTexto(texto, rncCli) : null;
    const f = desdeLectura(combinarQRyTexto(dq, dt), file.name);
    if (texto) f._texto = texto;
    return f;
  }
  if (texto.replace(/\s/g, "").length < 40) { it.texto(`Leyendo el texto de ${file.name}…`); texto = await ocr(canvas, it.progreso); }
  const d = extraerDeTexto(texto, rncCli);
  if (![d.rnc, d.ncf, d.fecha, d.total || d.subtotal].some(Boolean)) throw new Error("sin datos");
  const f = desdeLectura(d, file.name); f._texto = texto;
  return f;
}

async function procesarLote(files) {
  const ids = [], res = { QR: 0, OCR: 0, Manual: 0 };
  const it = itemCola(`Leyendo 0 de ${files.length}…`);
  for (let i = 0; i < files.length; i++) {
    it.texto(`Leyendo ${i + 1} de ${files.length}: ${files[i].name}`); it.progreso(i / files.length);
    let f;
    try { f = await leerArchivo(files[i], it); }
    catch { f = nuevaFactura({ notas: `No se pudo leer: ${files[i].name}` }); }
    res[f.origen]++;
    const textos = f._texto;
    const limpio = limpiar(f); if (textos) textosLeidos[limpio.id] = textos;
    facturas.push(limpio); ids.push(limpio.id);
    guardarTodo(); render();
  }
  it.quitar();
  const otroMes = ids.map((id) => facturas.find((f) => f.id === id)).filter((f) => f && f.periodo !== periodo).length;
  const partes = [res.QR && `${res.QR} por QR`, res.OCR && `${res.OCR} por texto`, res.Manual && `${res.Manual} sin leer`, otroMes && `${otroMes} a otro mes por su fecha`].filter(Boolean).join(", ");
  toast(`${files.length} factura${files.length === 1 ? "" : "s"}: ${partes}`, { texto: "Revisar", fn: () => iniciarRevision(ids) });
  if (files.length === 1) iniciarRevision(ids);
}
const textosLeidos = {}; // texto leído por factura, solo durante la sesión

$("#fileLote").onchange = (e) => { const fs = [...e.target.files]; e.target.value = ""; if (fs.length) procesarLote(fs); };
$("#mManual").onclick = () => abrirFactura(null);

// =====================================================================
//  Ráfaga QR
// =====================================================================
const rp = $("#rapido");
llenarSelect(rp.tipoBS, TIPOS_BS); llenarSelect(rp.formaPago, FORMAS_PAGO);
let rafaga = false, escaneando = false, rfCuenta = 0, rfF = null, rfCalc = "18", rfDestinoCliente = null;
let camara = null, guardadosRafaga = new Set(), _abriendo = null, zoomNivel = 1;

$("#mRafaga").onclick = () => {
  rafaga = true; rfCuenta = 0; guardadosRafaga = new Set(); $("#rfContador").textContent = "0 guardadas";
  $("#dlgQR").showModal(); escanear();
};
const ESTADO_BUSCAR = "Pon el código QR dentro del cuadro";
// La cámara se abre una sola vez por ráfaga: entre factura y factura solo se pausa la búsqueda
async function escanear() {
  rp.hidden = true; escaneando = true;
  $("#estadoQR").textContent = ESTADO_BUSCAR;
  if (camara && camara.activo) return;
  if (_abriendo) return _abriendo;
  _abriendo = (async () => {
    try {
      camara = await escanerEnVivo($("#video"), alLeerQR, {
        vivo: () => rafaga, buscando: () => rafaga && escaneando,
        alInvalido: () => { $("#estadoQR").textContent = "Ese QR no es de una factura electrónica"; setTimeout(() => escaneando && ($("#estadoQR").textContent = ESTADO_BUSCAR), 1800); },
      });
      if (!rafaga) { camara.parar(); camara = null; return; }
      $("#btnLinterna").hidden = !camara.puedeLinterna; $("#btnLinterna").setAttribute("aria-pressed", "false");
      zoomNivel = 1; $("#btnZoom").hidden = !(camara.zoomMax >= 2); $("#btnZoom b").textContent = "1×";
    } catch { $("#estadoQR").textContent = "No se pudo abrir la cámara. Permite el acceso, o usa “Foto” para tomar una."; }
    finally { _abriendo = null; }
  })();
  return _abriendo;
}
function apagarCamara() { if (camara) { camara.parar(); camara = null; } $("#btnLinterna").hidden = $("#btnZoom").hidden = true; }
$("#btnLinterna").onclick = (e) => { const b = e.currentTarget, on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(on)); if (camara) camara.linterna(on); };
$("#btnZoom").onclick = () => {
  if (!camara) return;
  zoomNivel = zoomNivel >= Math.min(3, camara.zoomMax) ? Math.max(1, camara.zoomMin) : zoomNivel + 1;
  camara.zoom(zoomNivel); $("#btnZoom b").textContent = `${zoomNivel}×`;
};
// Pitido corto al leer (sin archivos de sonido)
let _audio;
function pitido() {
  try {
    _audio = _audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = _audio.createOscillator(), g = _audio.createGain(), t0 = _audio.currentTime;
    o.type = "sine"; o.frequency.value = 1320; g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    o.connect(g).connect(_audio.destination); o.start(t0); o.stop(t0 + 0.13);
  } catch {}
}
function alLeerQR(valor) {
  if (!escaneando) return;
  const d = interpretarQR(valor); if (!d) return;
  // La misma factura que se acaba de guardar sigue frente a la cámara: no se vuelve a abrir
  const clave = `${d.rnc}|${d.ncf}`;
  if (guardadosRafaga.has(clave)) { $("#estadoQR").textContent = "Esa ya la leíste. Pasa a la siguiente."; return; }
  escaneando = false;
  if (navigator.vibrate) navigator.vibrate(40);
  pitido(); reanimar($("#mira"), "leido");
  rfF = desdeLectura(d); rfDestinoCliente = null;
  rfCalc = rfF._calc || "18";
  pintarRapido();
}
function pintarRapido() {
  const f = rfF;
  rp.suplidor.value = f.suplidor; rp.tipoBS.value = f.tipoBS; rp.formaPago.value = f.formaPago;
  // Suplidor que la app no conoce: se pide el nombre una sola vez
  const nuevo = !sup[soloDigitos(f.rnc)];
  $("#rpNuevo").hidden = !nuevo; rp.suplidor.classList.toggle("nuevo", nuevo);
  $("#dlSuplidoresRp").innerHTML = Object.values(sup).map((s) => `<option value="${esc(s)}">`).join("");
  const tc = tipoComprobante(f.ncf);
  $("#rpMeta").textContent = `RNC ${f.rnc}   ${f.ncf}${tc ? " (" + tc.nombre + ")" : ""}   ${fechaCorta(f.fecha)}`;
  recalcularRapido();
  // Avisos: duplicada / es de otro cliente / consumo
  const cl = cliente(); const al = $("#rpAlerta"); al.hidden = true; al.innerHTML = "";
  const dup = esDuplicada(f);
  if (dup) { al.hidden = false; al.innerHTML = `<b>Ya está registrada</b> en ${esc(cl.nombre)}.`; }
  else if (f.rncComprador && cl.rnc && f.rncComprador !== cl.rnc) {
    const otro = clientes.find((c) => c.rnc === f.rncComprador);
    al.hidden = false;
    al.innerHTML = otro ? `Esta factura es de <b>${esc(otro.nombre)}</b> (RNC ${esc(otro.rnc)}), no de ${esc(cl.nombre)}.<br><button type="button" class="btn chico" id="rpMover">Guardarla en ${esc(otro.nombre)}</button>`
      : `Esta factura está a nombre del RNC ${esc(f.rncComprador)}, no de ${esc(cl.nombre)}. No le da crédito fiscal.`;
    if (otro) $("#rpMover").onclick = () => { rfDestinoCliente = otro; al.innerHTML = `Se guardará en <b>${esc(otro.nombre)}</b>.`; };
  } else if (tc && tc.cod === "E32") { al.hidden = false; al.innerHTML = `<b>Factura de consumo (E32):</b> no da crédito fiscal.`; }
  $("#rpGuardar").textContent = dup ? "Guardar de todos modos" : "Guardar y seguir";
  rp.hidden = false;
}
function destinoRapido() { return rfF._destino || cliente().destino; }
function recalcularRapido() {
  const destino = destinoRapido();
  if (rfCalc !== "manual") Object.assign(rfF, desglose(rfF.total, rfCalc, destino));
  $("#rpTotal").textContent = money(rfF.total);
  if (document.activeElement !== rp.itbis) rp.itbis.value = n(rfF.itbis).toFixed(2);
  $("#rpBaseLbl").textContent = destino === "bienes" ? "Bienes" : "Servicios";
  $("#rpBase").textContent = money(rfF.bienes + rfF.servicios);
  $$("#rpCalculo button").forEach((b) => b.classList.toggle("on", b.dataset.c === rfCalc));
}
$("#rpCalculo").onclick = (e) => { const b = e.target.closest("button"); if (b) { rfCalc = b.dataset.c; recalcularRapido(); } };
rp.itbis.oninput = () => {
  rfCalc = "manual";
  Object.assign(rfF, desgloseConItbis(rfF.total, rp.itbis.value, 0, destinoRapido()));
  recalcularRapido();
};
function leerRapido() {
  rfF.suplidor = rp.suplidor.value.trim(); rfF.tipoBS = rp.tipoBS.value; rfF.formaPago = rp.formaPago.value;
  rfF.itbisEstimado = false; // se vio el ITBIS con la factura en la mano
  if (rfDestinoCliente) rfF.clienteId = rfDestinoCliente.id;
  return rfF;
}
rp.onsubmit = (e) => {
  e.preventDefault();
  const f = leerRapido();
  const cl = clientes.find((c) => c.id === f.clienteId);
  recordar(f, cl); facturas.push(limpiar(f)); guardarTodo();
  guardadosRafaga.add(`${f.rnc}|${f.ncf}`);
  rfCuenta++; $("#rfContador").textContent = `${rfCuenta} guardada${rfCuenta === 1 ? "" : "s"}`;
  escanear();
  const mesF = mesDel606(f);
  if (mesF !== periodo) $("#estadoQR").textContent = `Guardada en ${mesNombre(mesF)} por su fecha. Sigue con la próxima.`;
};
$("#rpSaltar").onclick = () => { if (rfF) guardadosRafaga.add(`${rfF.rnc}|${rfF.ncf}`); escanear(); };
$("#rpCompleta").onclick = () => { const f = leerRapido(); terminarRafaga(); abrirFactura(null, f); };
function terminarRafaga() { rafaga = false; escaneando = false; apagarCamara(); if ($("#dlgQR").open) $("#dlgQR").close(); render(); }
$("#btnTerminar").onclick = () => { terminarRafaga(); if (rfCuenta) toast(`${rfCuenta} factura${rfCuenta === 1 ? "" : "s"} guardada${rfCuenta === 1 ? "" : "s"} por QR`); };
$("#dlgQR").addEventListener("close", () => { rafaga = false; escaneando = false; apagarCamara(); });
$("#fileFoto").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; terminarRafaga(); if (f) procesarLote([f]); };

// =====================================================================
//  Formulario completo y cola de revisión
// =====================================================================
const frm = $("#frmFactura");
llenarSelect(frm.tipoBS, TIPOS_BS); llenarSelect(frm.tipoRetIsr, TIPOS_RET_ISR);
$("#pagos").innerHTML = Object.entries(FORMAS_PAGO).map(([k, v]) => `<button type="button" data-p="${k}">${esc(v.split(" / ")[0])}</button>`).join("");
$("#pagos").onclick = (e) => { const b = e.target.closest("button"); if (b) { frm.formaPago.value = b.dataset.p; pintarPago(); } };
const pintarPago = () => $$("#pagos button").forEach((b) => b.classList.toggle("on", b.dataset.p === frm.formaPago.value));

let editando = null, base = null, revCola = [], revIdx = -1, itbisConfirmado = false;
const tocados = new Set();

function iniciarRevision(ids) {
  revCola = ids.filter((id) => facturas.some((f) => f.id === id));
  if (!revCola.length) return toast("No hay facturas para revisar");
  revIdx = 0; abrirFactura(revCola[0]);
}
const enRevision = () => revIdx >= 0 && revIdx < revCola.length;

function abrirFactura(id, datos) {
  editando = id ? facturas.find((f) => f.id === id) : null;
  if (id && !editando) return;
  base = editando || (datos && datos.id ? datos : nuevaFactura(datos || {}));
  tocados.clear(); itbisConfirmado = false;
  for (const el of frm.elements) {
    if (!el.name) continue;
    const v = base[el.name];
    el.value = el.type === "number" ? (n(v) ? v : "") : (v == null ? "" : v);
  }
  pintarPago();
  $$("#segCalc button").forEach((b) => b.classList.remove("on"));
  $("#dlSuplidores").innerHTML = Object.values(sup).map((s) => `<option value="${esc(s)}">`).join("");
  $("#lnkDGII").hidden = !base.qrUrl; if (base.qrUrl) $("#lnkDGII").href = base.qrUrl;
  const texto = base._texto || textosLeidos[base.id];
  $("#detTexto").hidden = !texto; $("#txtLeido").textContent = texto || "";
  const clF = clienteDe(base) || cliente();
  $("#dlgFactura").style.cssText = vars(clF);
  $("#formTab").textContent = clF ? clF.nombre : "";
  $("#origenFactura").className = "origen " + base.origen;
  $("#origenFactura").textContent = { QR: base.itbisEstimado ? "Leída del QR · ITBIS calculado del total" : "Leída del QR", OCR: "Leída del texto · revisa cada dato", Manual: editando ? "Escrita a mano" : "Nueva, a mano" }[base.origen];
  pintarTituloForm();
  $("#btnBorrar").style.visibility = editando ? "visible" : "hidden";
  $("#detAvanzado").open = [base.itbisRet, base.retIsr, base.itbisCosto, base.itbisProp, base.isc, base.otros].some((x) => n(x));

  const rev = enRevision();
  $("#colaRev").innerHTML = !rev ? "" : revCola.length <= 10
    ? `<span class="segs" aria-hidden="true">${revCola.map((_, i) => `<i class="${i <= revIdx ? "on" : ""}"></i>`).join("")}</span><span>${revIdx + 1}/${revCola.length}</span>`
    : `<span>Revisando ${revIdx + 1} de ${revCola.length}</span>`;
  $("#btnGuardar").textContent = rev ? (revIdx === revCola.length - 1 ? "Guardar y terminar" : "Guardar y siguiente") : "Guardar";
  $("#btnGuardarOtra").textContent = rev ? "Saltar" : "Guardar y otra";
  $("#btnGuardarOtra").hidden = !rev && !!editando;
  $("#btnGuardarOtra").parentElement.classList.toggle("solo", $("#btnGuardarOtra").hidden);

  actualizarAvisos();
  if (!$("#dlgFactura").open) $("#dlgFactura").showModal();
  else reanimar($(".form-cuerpo"), "hoja-nueva"); // "Guardar y otra" o la siguiente de la revisión: entra una hoja nueva
  $(".form-cuerpo").scrollTop = 0;
  if (!editando && !base.rnc) setTimeout(() => frm.rnc.focus(), 80);
}

function leerForm() {
  const f = Object.assign({}, base);
  for (const el of frm.elements) { if (el.name) f[el.name] = el.type === "number" ? n(el.value) : el.value.trim(); }
  f.rnc = soloDigitos(f.rnc); f.ncf = f.ncf.toUpperCase().replace(/[\s-]/g, ""); f.ncfMod = f.ncfMod.toUpperCase().replace(/[\s-]/g, "");
  f.itbisEstimado = !!base.itbisEstimado && !itbisConfirmado;
  return f;
}

function pintarTituloForm() {
  $("#tituloFactura").textContent = frm.suplidor.value.trim() || (editando ? "Factura" : "Nueva factura");
  const rnc = soloDigitos(frm.rnc.value);
  $("#metaFactura").textContent = [rnc && "RNC " + rnc, frm.fecha.value && fechaCorta(frm.fecha.value)].filter(Boolean).join("  ·  ");
}

// Sugiere un e-NCF corregido: confusiones del OCR (O→0, I→1…) y ceros que faltan en la secuencia
function sugerirNCF(v) {
  let s = String(v || "").toUpperCase().replace(/[\s-]/g, "");
  if (!s || tipoComprobante(s)) return "";
  if (s[0] === "8") s = "B" + s.slice(1);
  if (/^[3-4]\d/.test(s)) s = "E" + s; // le faltó la E
  s = s[0] + s.slice(1).replace(/[OQD]/g, "0").replace(/[IL|]/g, "1").replace(/S/g, "5").replace(/Z/g, "2").replace(/B/g, "8");
  const m = s.match(/^([BE])(\d{2})(\d+)$/);
  if (!m) return "";
  const largo = m[1] === "B" ? 8 : 10;
  let sec = m[3];
  if (sec.length < largo) sec = sec.padStart(largo, "0");
  else if (sec.length > largo && /^0+/.test(sec)) sec = sec.slice(sec.length - largo);
  const r = m[1] + m[2] + sec;
  return tipoComprobante(r) ? r : "";
}

function actualizarAvisos(todo = false) {
  const f = leerForm(), cl = clienteDe(f) || cliente();
  const avisos = validar(f, { cliente: cl, esDuplicada });
  $$("small.err[data-e]", frm).forEach((s) => {
    const a = avisos.find((x) => x.campo === s.dataset.e);
    const ver = a && (todo || tocados.has(s.dataset.e) || editando);
    s.textContent = ver ? a.msg : "";
    { const cp = s.closest(".campo"); if (cp) cp.classList.toggle("invalido", !!ver); }
  });
  const sug = avisos.some((a) => a.campo === "ncf") ? sugerirNCF(frm.ncf.value) : "";
  $("#sugNcf").hidden = !sug;
  if (sug) $("#sugNcf").innerHTML = `¿Quisiste decir? <button type="button" data-ncf="${sug}">${sug}</button>`;
  const tc = tipoComprobante(f.ncf);
  $("#ncfTipo").textContent = tc ? `${tc.cod} · ${tc.nombre}` : "";
  $("#ncfTipo").className = "ncf-tipo" + (tc && (tc.papel || tc.cod === "E32") ? " mal" : "");
  pintarTituloForm();
  $("#avisosGen").innerHTML = avisos.filter((a) => a.campo === "general").map((a) => `<div>${esc(a.msg)}</div>`).join("");
  // ITBIS calculado del QR: pedir confirmación
  $("#itbisEst").hidden = !f.itbisEstimado;
  // Sugerencias (retenciones)
  const sugs = sugerencias(f, { cliente: cl });
  $("#sugerencias").innerHTML = sugs.map((s) => `<div class="sug"><span>${esc(s.msg)}</span><button type="button" class="btn chico" data-sug="${s.id}">${esc(s.boton)}</button></div>`).join("");
  $("#sugerencias")._sugs = sugs;
  const cu = $("#cuadre");
  if (!n(f.total)) { cu.className = "cuadre"; cu.textContent = ""; }
  else {
    const dif = r2(n(f.total) - totalFactura(f));
    if (Math.abs(dif) <= 1) { cu.className = "cuadre ok"; cu.textContent = "✓ Los montos cuadran con el total de la factura"; }
    else { cu.className = "cuadre mal"; cu.textContent = `Diferencia de ${money(Math.abs(dif))} con el total: ${dif > 0 ? "falta" : "sobra"} un monto.`; }
  }
  $("#pieAdelantar").textContent = money(itbisPorAdelantar(f));
  $("#campoNcfMod").hidden = !(/^(B03|B04|E33|E34)/.test(f.ncf) || f.ncfMod);
  return avisos;
}

const CAMPOS_ITBIS = ["itbis", "bienes", "servicios", "propina", "total"];
frm.addEventListener("input", (e) => {
  const nm = e.target.name;
  if (CAMPOS_ITBIS.includes(nm) && nm !== "total") itbisConfirmado = true;
  if (nm === "rnc") {
    const d = soloDigitos(e.target.value);
    if (d.length === 11) frm.tipoId.value = "2"; else if (d.length === 9) frm.tipoId.value = "1";
    if ((d.length === 9 || d.length === 11) && !frm.suplidor.value) {
      const m = aplicarMemoria({ rnc: d, suplidor: "", tipoBS: frm.tipoBS.value, formaPago: frm.formaPago.value }, clienteDe(base) || cliente());
      if (m.suplidor) { frm.suplidor.value = m.suplidor; frm.tipoBS.value = m.tipoBS; frm.formaPago.value = m.formaPago; pintarPago(); }
    }
  }
  if (nm === "suplidor" && !frm.rnc.value) {
    const rnc = Object.keys(sup).find((k) => sup[k] === e.target.value);
    if (rnc) { frm.rnc.value = rnc; frm.tipoId.value = rnc.length === 11 ? "2" : "1"; }
  }
  actualizarAvisos();
});
frm.addEventListener("focusout", (e) => {
  const nm = e.target.name; if (!nm) return;
  tocados.add(["bienes", "servicios"].includes(nm) ? "montos" : nm);
  actualizarAvisos();
});
$("#sugNcf").onclick = (e) => {
  const b = e.target.closest("button[data-ncf]"); if (!b) return;
  e.preventDefault(); frm.ncf.value = b.dataset.ncf; tocados.add("ncf"); actualizarAvisos();
};
$("#btnItbisOk").onclick = () => { itbisConfirmado = true; actualizarAvisos(); toast("ITBIS confirmado"); };
$("#sugerencias").onclick = (e) => {
  const b = e.target.closest("[data-sug]"); if (!b) return;
  const s = ($("#sugerencias")._sugs || []).find((x) => x.id === b.dataset.sug); if (!s) return;
  for (const [k, v] of Object.entries(s.cambios)) if (frm[k]) frm[k].value = typeof v === "number" ? (v ? v.toFixed(2) : "") : v;
  $("#detAvanzado").open = true; actualizarAvisos();
};
$("#segCalc").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (!n(frm.total.value)) { toast("Escribe primero el total de la factura"); frm.total.focus(); return; }
  const destino = n(frm.servicios.value) && !n(frm.bienes.value) ? "servicios" : n(frm.bienes.value) && !n(frm.servicios.value) ? "bienes" : (base._destino || (cliente() && cliente().destino) || "bienes");
  const d = desglose(frm.total.value, b.dataset.c, destino, n(frm.isc.value) + n(frm.otros.value));
  ["bienes", "servicios", "itbis", "propina"].forEach((k) => (frm[k].value = d[k] ? d[k].toFixed(2) : ""));
  $$("#segCalc button").forEach((x) => x.classList.toggle("on", x === b));
  itbisConfirmado = true;
  actualizarAvisos();
};

async function guardarForm(siguiente) {
  const f = leerForm();
  const av = actualizarAvisos(true);
  if (av.length && !(await confirmar(`Tiene ${av.length} dato${av.length === 1 ? "" : "s"} por revisar. ¿Guardarla así?`, "Guardar así"))) return;
  const cl = clienteDe(f);
  recordar(f, cl);
  const limpio = limpiar(f);
  const i = facturas.findIndex((x) => x.id === f.id);
  if (i >= 0) facturas[i] = limpio; else facturas.push(limpio);
  guardarTodo(); render();
  if (enRevision()) return avanzarRevision();
  if (siguiente) { const mesF = mesDel606(limpio); toast(mesF !== periodo ? `Guardada en ${mesNombre(mesF)} (por su fecha)` : "Guardada"); abrirFactura(null, { fecha: f.fecha, formaPago: f.formaPago }); return; }
  cerrarForm();
  const mesF = mesDel606(limpio);
  toast(mesF !== periodo ? `${editando ? "Factura actualizada" : "Factura guardada"} en ${mesNombre(mesF)} (por su fecha)` : editando ? "Factura actualizada" : "Factura guardada");
}
function avanzarRevision() {
  revIdx++;
  if (revIdx < revCola.length) abrirFactura(revCola[revIdx]);
  else { const t = revCola.length; revCola = []; revIdx = -1; cerrarForm(); toast(`Revisión terminada: ${t} factura${t === 1 ? "" : "s"}`); }
}
frm.addEventListener("submit", (e) => { e.preventDefault(); guardarForm(false); });
$("#btnGuardarOtra").onclick = () => (enRevision() ? avanzarRevision() : guardarForm(true));
frm.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); guardarForm(!editando && !enRevision()); } });

function cerrarForm() { revCola = []; revIdx = -1; if ($("#dlgFactura").open) $("#dlgFactura").close(); render(); }
$("#btnCerrarForm").onclick = async () => {
  if (!editando && (frm.rnc.value || frm.ncf.value) && !(await confirmar("¿Descartar esta factura sin guardarla?", "Descartar", true))) return;
  cerrarForm();
};
$("#dlgFactura").addEventListener("cancel", (e) => { e.preventDefault(); $("#btnCerrarForm").click(); });
$("#btnBorrar").onclick = () => {
  if (!editando) return;
  const b = editando, idx = facturas.indexOf(b);
  facturas.splice(idx, 1); borradas[b.id] = Date.now(); guardarTodo();
  if (enRevision()) { revCola.splice(revIdx, 1); revIdx--; avanzarRevision(); } else cerrarForm();
  toast("Factura borrada", { texto: "Deshacer", fn: () => { facturas.splice(idx, 0, b); delete borradas[b.id]; guardarTodo(); render(); } });
};

// =====================================================================
//  Exportar: el Excel se copia y se pega en la herramienta 606 de la DGII
// =====================================================================
const casillasActivas = () => new Set(cfg.casillas || CASILLAS_DEF);

function pintarCasillas() {
  const act = casillasActivas();
  const vistas = new Set();
  $("#casillas").innerHTML = COLS_DGII.filter((c) => !vistas.has(c.cas) && vistas.add(c.cas)).map((c) => {
    const calc = CASILLAS_CALC.includes(c.cas);
    return `<label class="casilla${calc ? " calc" : ""}"><input type="checkbox" value="${c.cas}" ${act.has(c.cas) && !calc ? "checked" : ""} ${calc ? "disabled" : ""}>
      <b>${c.cas}</b><span>${esc(c.h)}${calc ? " (la calcula la herramienta)" : ""}</span></label>`;
  }).join("");
}
$("#casillas").onchange = () => {
  cfg.casillas = $$("#casillas input:checked").map((i) => +i.value).sort((a, b) => a - b);
  guardarTodo(); renderExportar();
};
$("#btnCasillasDef").onclick = () => { cfg.casillas = null; guardarTodo(); renderExportar(); toast("Casillas restablecidas"); };

async function listoParaExportar(lista) {
  if (!lista.length) { toast("No hay facturas en este período"); return false; }
  const c = lista.filter(necesitaRevision).length;
  return !c || confirmar(`${c} factura${c === 1 ? " tiene" : "s tienen"} datos por revisar. ¿Exportar de todos modos?`, "Exportar");
}
function nombreArchivo(ext, cl = cliente()) {
  const { d, h } = rangoAct(), id = cl.rnc || cl.nombre.replace(/\W+/g, "_");
  return `606_${id}_${d.replace("-", "")}${d === h ? "" : "-" + h.replace("-", "")}.${ext}`;
}

function descargar(nombre, contenido, tipo) {
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(contenido instanceof Blob ? contenido : new Blob([contenido], { type: tipo }));
    a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`Descargado: ${nombre}`);
    return true;
  } catch { toast("Este navegador no permitió la descarga. Usa “Copiar filas”."); return false; }
}

const excelDe = (cl, lista) => XLSX_MIN.crear(hojasExcel(cl, lista, casillasActivas()));
async function descargarExcel(cl, preguntar = true) {
  const lista = facturasRango(cl.id);
  if (preguntar && !(await listoParaExportar(lista))) return false;
  if (!lista.length) return false;
  descargar(nombreArchivo("xlsx", cl), excelDe(cl, lista));
  return true;
}
$("#btnXlsx").onclick = async (e) => { const b = e.currentTarget; if (await descargarExcel(cliente())) celebrar(b); };
$("#listaExcel").onclick = (e) => {
  const b = e.target.closest("[data-xlsx]"); if (!b) return;
  const cl = clientes.find((c) => c.id === b.dataset.xlsx); if (cl) descargarExcel(cl).then((ok) => ok && celebrar(b));
};
$("#btnXlsxTodos").onclick = async () => {
  const lista = clientes.filter((c) => facturasRango(c.id).length);
  const rev = lista.filter((c) => facturasRango(c.id).some(necesitaRevision)).length;
  if (rev && !(await confirmar(`${rev} cliente${rev === 1 ? " tiene" : "s tienen"} facturas por revisar. ¿Descargar todos de todos modos?`, "Descargar"))) return;
  for (const cl of lista) { await descargarExcel(cl, false); await new Promise((r) => setTimeout(r, 450)); }
  toast(`${lista.length} archivos de Excel descargados`);
};

async function copiar(texto, msg) {
  try { await navigator.clipboard.writeText(texto); toast(msg); }
  catch { toast("No se pudo copiar en este navegador"); }
}
$("#btnCopiarCab").onclick = () => {
  const cl = cliente();
  if (!cl.rnc) { toast("Falta el RNC del cliente"); return abrirCliente(cl.id); }
  const cant = facturasRango(cl.id).length;
  copiar(`${cl.rnc}\n${rangoAct().d.replace("-", "")}\n${cant}`, "Encabezado copiado (RNC, período y cantidad). Pégalo en la celda C4.");
};
$("#btnCopiar").onclick = async () => {
  const lista = facturasRango(clienteId);
  if (!(await listoParaExportar(lista))) return;
  const act = casillasActivas();
  const tsv = lista.map((f) => COLS_DGII.map((c) => textoCelda(valorDGII(c, f, act), c)).join("\t")).join("\n");
  copiar(tsv, `${lista.length} filas copiadas. Pégalas en B12 con Pegado especial → Valores.`);
};

$("#btnTxt").onclick = async () => {
  const cl = cliente(), lista = facturasRango(cl.id);
  if (!cl.rnc) { toast("Falta el RNC del cliente"); return abrirCliente(cl.id); }
  if (!(await listoParaExportar(lista))) return;
  const per = rangoAct().d.replace("-", "");
  descargar(`DGII_F_606_${cl.rnc}_${per}.TXT`, [`606|${cl.rnc}|${per}|${lista.length}`, ...lista.map(fila606TXT)].join("\r\n"), "text/plain");
};
$("#btnCsv").onclick = async () => {
  const lista = facturasRango(clienteId);
  if (!(await listoParaExportar(lista))) return;
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
  const filas = [["Período", "Suplidor", ...COLS_DGII.map((c) => c.h2 || c.h)], ...lista.map((f) => [f.periodo.replace("-", ""), f.suplidor || "", ...COLS_DGII.map((c) => textoCelda(valorDGII(c, f, null), c))])];
  descargar(nombreArchivo("csv"), "﻿" + filas.map((r) => r.map(q).join(",")).join("\r\n"), "text/csv");
};
$("#btnEnviado").onclick = () => {
  const cl = cliente(), p = rangoAct().d; if (!cl.enviados) cl.enviados = {};
  if (cl.enviados[p]) delete cl.enviados[p]; else cl.enviados[p] = Date.now();
  cl.modificado = Date.now();
  guardarTodo(); render(); toast(cl.enviados[p] ? `Marcado como enviado (${mesNombre(p)})` : "Marca quitada");
  if (cl.enviados[p]) celebrar($("#btnEnviado .ic-tile"));
};

// =====================================================================
//  Respaldo y pasar datos a otro equipo
// =====================================================================
function paqueteDatos() {
  // Solo las borradas de los últimos 120 días viajan en el respaldo
  const lim = Date.now() - 120 * 864e5;
  const b = {}; for (const [k, v] of Object.entries(borradas)) if (v > lim) b[k] = v;
  return { app: "factura606", v: 3, fecha: Date.now(), clientes, facturas, sup, borradas: b };
}
const nombreRespaldo = () => `respaldo_factura606_${new Date().toISOString().slice(0, 10)}.json`;
function guardarRespaldo() {
  if (descargar(nombreRespaldo(), JSON.stringify(paqueteDatos()), "application/json")) { cfg.respaldo = Date.now(); guardarTodo(); render(); }
}
async function enviarAOtroEquipo() {
  const archivo = new File([JSON.stringify(paqueteDatos())], nombreRespaldo(), { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: "Datos de Factura 606", text: "Ábrelo en Factura 606 → Ajustes → Recibir datos." });
      cfg.respaldo = Date.now(); guardarTodo(); render(); toast("Datos enviados"); return;
    } catch (e) { if (e && e.name === "AbortError") return; }
  }
  guardarRespaldo();
}

// Une los datos de un respaldo con los de este equipo: agrega lo nuevo y actualiza lo que se cambió después.
function fusionar(d) {
  const r = { nc: 0, nf: 0, act: 0, bor: 0 };
  const remap = {};
  for (const c of d.clientes || []) {
    const mismo = clientes.find((x) => x.id === c.id);
    if (mismo) { if ((c.modificado || 0) > (mismo.modificado || 0)) { Object.assign(mismo, c); r.act++; } continue; }
    const porRnc = clientes.find((x) => x.rnc && x.rnc === c.rnc);
    if (porRnc) { remap[c.id] = porRnc.id; continue; }
    clientes.push(c); r.nc++;
  }
  const porId = new Map(facturas.map((f, i) => [f.id, i]));
  for (const f0 of d.facturas || []) {
    if (borradas[f0.id] && borradas[f0.id] >= (f0.modificada || 0)) continue;
    const f = remap[f0.clienteId] ? { ...f0, clienteId: remap[f0.clienteId] } : f0;
    const i = porId.get(f.id);
    if (i === undefined) { facturas.push(f); porId.set(f.id, facturas.length - 1); r.nf++; }
    else if ((f.modificada || 0) > (facturas[i].modificada || 0)) { facturas[i] = f; r.act++; }
  }
  for (const [id, ts] of Object.entries(d.borradas || {})) {
    const i = facturas.findIndex((f) => f.id === id);
    if (i >= 0 && (facturas[i].modificada || 0) <= ts) { facturas.splice(i, 1); r.bor++; }
    borradas[id] = Math.max(borradas[id] || 0, ts);
  }
  sup = Object.assign({}, d.sup, sup);
  return r;
}

$("#btnBackup").onclick = guardarRespaldo;
$("#btnEnviarEquipo").onclick = enviarAOtroEquipo;
$("#fileImport").onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = ""; if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (Array.isArray(d)) { // respaldo de la primera versión (solo facturas)
      if (!cliente()) return toast("Elige primero el cliente al que van esas facturas");
      const ids = new Set(facturas.map((f) => f.id));
      const nuevas = d.filter((f) => f && f.id && !ids.has(f.id)).map((f) => ({ origen: "Manual", ...f, clienteId }));
      facturas.push(...nuevas); guardarTodo(); render(); return toast(`${nuevas.length} facturas restauradas en ${cliente().nombre}`);
    }
    if (d.app === "factura606-crudo" && d.datos) { // respaldo de emergencia de la pantalla de error
      const leer = (k, def) => { try { const v = JSON.parse(d.datos[k]); return v == null ? def : v; } catch { return def; } };
      d.app = "factura606"; d.clientes = leer("f606_clientes", []); d.facturas = leer("f606_facturas", []); d.sup = leer("f606_suplidores", {}); d.borradas = leer("f606_borradas", {});
    }
    if (d.app !== "factura606") throw 0;
    const r = fusionar(d);
    guardarTodo(); render();
    toast([`${r.nc} clientes y ${r.nf} facturas nuevas`, r.act && `${r.act} actualizadas`, r.bor && `${r.bor} borradas`].filter(Boolean).join(", "));
  } catch { toast("Ese archivo no es un respaldo de Factura 606"); }
};

// =====================================================================
//  Ajustes
// =====================================================================
$("#btnEditarCliente").onclick = () => abrirCliente(clienteId);
// =====================================================================
//  Suplidores: lista para añadir, corregir, quitar o pegar desde Excel
//  sup = { rnc: nombre }. El QR del e-CF no trae el nombre; sale de aquí.
// =====================================================================
const rncValido = (r) => r.length === 9 || r.length === 11;
const usosSup = (rnc) => facturas.filter((f) => soloDigitos(f.rnc) === rnc).length;
function pintarSuplidores() {
  const q = $("#buscarSup").value.toLowerCase().trim(), qd = soloDigitos(q);
  const lista = Object.entries(sup).filter(([r, nm]) => !q || nm.toLowerCase().includes(q) || (qd && r.includes(qd)))
    .sort((a, b) => a[1].localeCompare(b[1], "es"));
  const total = Object.keys(sup).length;
  $("#supCuenta").textContent = total ? `${total}` : "";
  $("#btnOlvidarSup").hidden = !total;
  $("#listaSup").innerHTML = lista.map(([r, nm]) => { const u = usosSup(r); return `<button class="cli" data-sup="${r}">
      <span class="cl-av" style="${tinte(r)}">${esc(iniciales(nm))}</span>
      <span style="min-width:0"><span class="nom">${esc(nm)}</span><span class="sub mono">${esc(r)}${u ? ` · ${u} factura${u === 1 ? "" : "s"}` : ""}</span></span>
      <svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>`; }).join("")
    || `<p class="nota">${total ? "Ningún suplidor coincide." : "Todavía no hay suplidores. Se guardan solos al escribir el nombre en una factura, o añádelos aquí."}</p>`;
}
function abrirSuplidores() { $("#buscarSup").value = ""; pintarSuplidores(); $("#dlgSuplidores").showModal(); }
$("#btnSuplidores").onclick = abrirSuplidores;
$("#btnCerrarSup").onclick = () => $("#dlgSuplidores").close();
$("#buscarSup").oninput = pintarSuplidores;
$("#dlgSuplidores").addEventListener("click", (e) => {
  if (e.target === $("#dlgSuplidores")) return $("#dlgSuplidores").close();
  const b = e.target.closest("[data-sup]"); if (b) abrirSup(b.dataset.sup);
});

let supEditando = null;
const frmS = $("#frmSup");
function abrirSup(rnc, nombre = "") {
  supEditando = rnc && sup[rnc] != null ? rnc : null;
  frmS.rnc.value = rnc || ""; frmS.nombre.value = supEditando ? sup[rnc] : nombre;
  $$("[data-se]").forEach((x) => (x.textContent = ""));
  $("#supTitulo").textContent = supEditando ? "Editar suplidor" : "Añadir suplidor";
  $("#btnBorrarSup").hidden = !supEditando;
  const u = supEditando ? usosSup(rnc) : 0;
  $("#supNota").hidden = !u; $("#supNota").textContent = u ? `Si cambias el nombre, también se corrige en ${u === 1 ? "su factura" : `sus ${u} facturas`}.` : "";
  $("#dlgSup").showModal();
  setTimeout(() => (supEditando || rnc ? frmS.nombre : frmS.rnc).focus(), 60);
}
$("#btnNuevoSup").onclick = () => abrirSup(null);
$("#btnCancelarSup").onclick = () => $("#dlgSup").close();
frmS.rnc.addEventListener("input", () => {
  const r = soloDigitos(frmS.rnc.value);
  if (!supEditando && rncValido(r) && sup[r]) $("[data-se=rnc]").textContent = `Ya está guardado como “${sup[r]}”. Si guardas, se cambia el nombre.`;
  else $("[data-se=rnc]").textContent = "";
});
frmS.addEventListener("submit", (e) => {
  e.preventDefault();
  const r = soloDigitos(frmS.rnc.value), nm = frmS.nombre.value.trim().replace(/\s+/g, " ");
  if (!rncValido(r)) { $("[data-se=rnc]").textContent = "El RNC lleva 9 dígitos y la cédula 11."; reanimar(frmS.rnc, "sacude"); return; }
  if (!nm) { $("[data-se=nombre]").textContent = "Escribe el nombre."; reanimar(frmS.nombre, "sacude"); return; }
  const antes = sup[r] || "";
  if (supEditando && supEditando !== r) delete sup[supEditando]; // le cambiaron el RNC
  sup[r] = nm;
  // Corrige el nombre en las facturas de ese RNC que tenían el nombre viejo o ninguno
  let cambiadas = 0;
  facturas.forEach((f) => { if (soloDigitos(f.rnc) === r && f.suplidor !== nm && (!f.suplidor || f.suplidor === antes)) { f.suplidor = nm; f.modificada = Date.now(); cambiadas++; } });
  guardarTodo(); $("#dlgSup").close(); pintarSuplidores(); render();
  toast(`Suplidor guardado${cambiadas ? ` · ${cambiadas} factura${cambiadas === 1 ? "" : "s"} corregida${cambiadas === 1 ? "" : "s"}` : ""}`);
});
$("#btnBorrarSup").onclick = async () => {
  const r = supEditando; if (!r) return;
  if (!(await confirmar(`¿Quitar a “${sup[r]}” de la lista? Sus facturas no se borran; la próxima vez que lo leas habrá que escribir el nombre.`, "Quitar", true))) return;
  const nm = sup[r]; delete sup[r]; clientes.forEach((c) => c.memo && delete c.memo[r]);
  guardarTodo(); $("#dlgSup").close(); pintarSuplidores(); renderAjustes();
  toast("Suplidor quitado", { texto: "Deshacer", fn: () => { sup[r] = nm; guardarTodo(); pintarSuplidores(); renderAjustes(); } });
};

// Pegar una lista: dos columnas copiadas de Excel (tabulador), o "RNC, nombre" / "RNC; nombre" / "nombre RNC"
function leerListaSup(texto) {
  const ok = [], malas = [];
  String(texto || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l) => {
    const partes = l.split(/\t|;|,(?=\s*\D)|\s{2,}|\s+[|-]\s+/).map((x) => x.trim()).filter(Boolean);
    let r = "", nm = "";
    const iR = partes.findIndex((x) => rncValido(soloDigitos(x)) && /^[\d\s-]+$/.test(x));
    if (iR >= 0) { r = soloDigitos(partes[iR]); nm = partes.filter((_, i) => i !== iR).join(" ").trim(); }
    else { const m = l.match(/(\d[\d-]{8,12}\d)/); if (m && rncValido(soloDigitos(m[1]))) { r = soloDigitos(m[1]); nm = l.replace(m[1], "").replace(/^[\s,;:|-]+|[\s,;:|-]+$/g, ""); } }
    if (/^(RNC|C[EÉ]DULA)$/i.test(partes[0] || "")) return; // fila de títulos
    if (r && nm) ok.push([r, nm.replace(/\s+/g, " ").slice(0, 80)]); else malas.push(l);
  });
  return { ok, malas };
}
function resumenPegar() {
  const { ok, malas } = leerListaSup($("#frmPegarSup").lista.value);
  const nuevos = ok.filter(([r]) => !sup[r]).length;
  $("#pegarResumen").textContent = !ok.length && !malas.length ? "" :
    `${ok.length} suplidor${ok.length === 1 ? "" : "es"} listo${ok.length === 1 ? "" : "s"} (${nuevos} nuevo${nuevos === 1 ? "" : "s"}, ${ok.length - nuevos} se actualiza${ok.length - nuevos === 1 ? "" : "n"})${malas.length ? ` · ${malas.length} línea${malas.length === 1 ? "" : "s"} sin RNC válido se omite${malas.length === 1 ? "" : "n"}` : ""}`;
  $("#btnOkPegar").disabled = !ok.length;
}
$("#btnPegarSup").onclick = () => { $("#frmPegarSup").reset(); resumenPegar(); $("#dlgPegarSup").showModal(); };
$("#btnCancelarPegar").onclick = () => $("#dlgPegarSup").close();
$("#frmPegarSup").lista.addEventListener("input", resumenPegar);
$("#frmPegarSup").addEventListener("submit", (e) => {
  e.preventDefault();
  const { ok } = leerListaSup($("#frmPegarSup").lista.value); if (!ok.length) return;
  ok.forEach(([r, nm]) => (sup[r] = nm));
  facturas.forEach((f) => { const r = soloDigitos(f.rnc); if (!f.suplidor && sup[r]) { f.suplidor = sup[r]; f.modificada = Date.now(); } });
  guardarTodo(); $("#dlgPegarSup").close(); pintarSuplidores(); render();
  toast(`${ok.length} suplidor${ok.length === 1 ? "" : "es"} agregado${ok.length === 1 ? "" : "s"}`);
});

$("#btnOlvidarSup").onclick = async () => {
  if (!(await confirmar("¿Olvidar todos los suplidores recordados? Las facturas no se borran.", "Olvidar", true))) return;
  sup = {}; clientes.forEach((c) => (c.memo = {})); guardarTodo(); render(); pintarSuplidores(); toast("Suplidores olvidados");
};
$("#chkOcrQR").onchange = (e) => { cfg.ocrConQR = e.target.checked; guardarTodo(); };
$("#btnOffline").onclick = async () => {
  const it = itemCola("Preparando la app para usarla sin internet…");
  try { await precargarLibs(it.progreso); it.quitar(); toast("Listo: ya puedes leer facturas sin internet"); }
  catch { it.quitar(); toast("No se pudo: revisa la conexión y que los archivos de los lectores estén subidos"); }
};

function cargarEjemplos() {
  const p = periodo, d = (x) => `${p}-${String(x).padStart(2, "0")}`;
  const mk = (datos) => { const c = nuevoCliente(datos); clientes.push(c); return c; };
  const a = mk({ nombre: "Colmado Don Pedro SRL", rnc: "131558877", tipo: "09", pago: "02" });
  const b = mk({ nombre: "Dra. Carmen Rosario", rnc: "00114567890", tipo: "02", pago: "03", destino: "servicios" });
  mk({ nombre: "Taller Hermanos Díaz", rnc: "130998812", tipo: "02", pago: "01" });
  const e = mk({ nombre: "Inversiones Peralta SAS", rnc: "132004455", tipo: "02", pago: "02" });
  e.enviados[p] = Date.now();
  const add = (cl, x) => { const f = Object.assign({ id: uid(), clienteId: cl.id, periodo: p, creada: Date.now() + Math.random() * 1000, modificada: Date.now(), tipoId: x.rnc.length === 11 ? "2" : "1",
    ncfMod: "", fechaPago: "", servicios: 0, bienes: 0, itbisRet: 0, itbisProp: 0, itbisCosto: 0, itbisPerc: 0, tipoRetIsr: "", retIsr: 0, isrPerc: 0, isc: 0, otros: 0, propina: 0, notas: "", qrUrl: "", rncComprador: "", itbisEstimado: false }, x);
    facturas.push(f); sup[x.rnc] = x.suplidor; };
  add(a, { origen: "QR", suplidor: "Distribuidora Corripio", rnc: "101001234", ncf: "E310000045210", fecha: d(2), bienes: 42372.88, itbis: 7627.12, total: 50000, tipoBS: "09", formaPago: "02" });
  add(a, { origen: "QR", suplidor: "Cervecería Nacional Dominicana", rnc: "101002345", ncf: "E310001288331", fecha: d(4), bienes: 25423.73, itbis: 4576.27, total: 30000, tipoBS: "09", formaPago: "04" });
  add(a, { origen: "OCR", suplidor: "Edenorte Dominicana", rnc: "101820001", ncf: "E310000458812", fecha: d(9), servicios: 6380, itbis: 0, total: 6380, tipoBS: "02", formaPago: "02" });
  add(a, { origen: "OCR", suplidor: "Papelería La Moderna", rnc: "131234567", ncf: "E31OOO0001234", fecha: d(11), bienes: 1525, itbis: 274.5, total: 1799.5, tipoBS: "02", formaPago: "01" });
  add(a, { origen: "Manual", suplidor: "Lic. Ana Pérez", rnc: "00112345678", ncf: "E310000000451", fecha: d(14), servicios: 15000, itbis: 2700, itbisRet: 2700, retIsr: 1500, tipoRetIsr: "02", fechaPago: "", total: 17700, tipoBS: "02", formaPago: "02" });
  add(b, { origen: "QR", suplidor: "Claro Dominicana", rnc: "101001577", ncf: "E310000873310", fecha: d(8), servicios: 2541.53, itbis: 457.47, total: 2999, tipoBS: "02", formaPago: "03" });
  add(b, { origen: "QR", suplidor: "Farmacia Carol", rnc: "101011299", ncf: "E310000220145", fecha: d(12), bienes: 3389.83, itbis: 610.17, total: 4000, tipoBS: "02", formaPago: "03", itbisEstimado: true });
  add(b, { origen: "Manual", suplidor: "Inmobiliaria Bella Vista", rnc: "130567123", ncf: "E310000000981", fecha: d(1), servicios: 35000, itbis: 6300, total: 41300, tipoBS: "03", formaPago: "02" });
  add(e, { origen: "QR", suplidor: "Altice Dominicana", rnc: "101010632", ncf: "E310004410023", fecha: d(6), servicios: 4237.29, itbis: 762.71, total: 5000, tipoBS: "02", formaPago: "03" });
  add(e, { origen: "QR", suplidor: "Shell Dominicana", rnc: "101005511", ncf: "E310000930087", fecha: d(10), bienes: 6000, itbis: 0, total: 6000, tipoBS: "02", formaPago: "03" });
  a.ultimo = Date.now(); b.ultimo = Date.now() - 1000; e.ultimo = Date.now() - 2000;
  clienteId = a.id; guardarTodo();
  location.hash = "inicio"; irA();
  toast("4 clientes de ejemplo agregados");
}
$("#btnEjemplo").onclick = cargarEjemplos;

// Bienvenida
$("#bvEmpezar").onclick = () => { cfg.bienvenida = true; guardarTodo(); $("#dlgBienvenida").close(); abrirCliente(null); };
$("#bvEjemplo").onclick = () => { cfg.bienvenida = true; guardarTodo(); $("#dlgBienvenida").close(); cargarEjemplos(); };
$("#dlgBienvenida").addEventListener("cancel", (e) => e.preventDefault());

// ---------- Actualizaciones ----------
try {
  if ("serviceWorker" in navigator) {
    const habiaSW = !!navigator.serviceWorker.controller;
    let recargando = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!habiaSW || recargando) return;
      recargando = true; almacen.vaciar().then(() => location.reload());
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
      reg.update();
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update(); });
    }).catch(() => {});
  }
} catch {}
$("#ajVersion").textContent = VERSION_APP;
$("#btnActualizar").onclick = async () => { toast("Buscando la última versión…"); await almacen.vaciar(); limpiarYRecargar(); };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { const antes = hoy.toDateString(); hoy = new Date(); if (antes !== hoy.toDateString()) render(); } });

// =====================================================================
//  Inicio
// =====================================================================
// =====================================================================
//  Contraseña de entrada
//  Se pide al abrir la app y al volver después del tiempo elegido. Solo se guarda una huella
//  (PBKDF2 con sal), nunca la contraseña. Tapa la app; los datos del navegador no se cifran.
//  El respaldo y "Pasar a otro equipo" no llevan la contraseña.
// =====================================================================
const ITER_CLAVE = 150000;
const aB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hayCripto = () => !!(window.crypto && crypto.subtle && window.isSecureContext);
async function huella(clave, sal, it) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
  return aB64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: it }, k, 256));
}
async function nuevaHuella(clave) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { sal: aB64(sal), hash: await huella(clave, sal, ITER_CLAVE), it: ITER_CLAVE };
}
async function claveCorrecta(clave) {
  const c = cfg.clave; if (!c) return true;
  return (await huella(clave, deB64(c.sal), c.it)) === c.hash;
}
function marcarConClave() { try { localStorage.setItem("f606_con_clave", cfg.clave ? "1" : "0"); } catch {} }

// Estos formularios nunca se envían al navegador: así la contraseña no puede terminar en la dirección de la página
["#frmBloqueo", "#frmClave"].forEach((s) => $(s).addEventListener("submit", (e) => e.preventDefault()));

// Mostrar u ocultar lo escrito (botón del ojo)
document.addEventListener("click", (e) => {
  const b = e.target.closest(".ver-clave"); if (!b) return;
  const i = b.parentElement.querySelector("input"); const ver = i.type === "password";
  i.type = ver ? "text" : "password"; b.classList.toggle("on", ver); b.setAttribute("aria-label", ver ? "Ocultar contraseña" : "Mostrar contraseña");
});

// ---------- Bloqueo ----------
let bloqueada = false, ocultaDesde = 0;
const ESPERA = "f606_espera"; // tras 5 intentos fallidos hay que esperar; recargar no lo salta
const leerEspera = () => { try { return JSON.parse(localStorage.getItem(ESPERA)) || { n: 0, hasta: 0 }; } catch { return { n: 0, hasta: 0 }; } };
const guardarEspera = (v) => { try { localStorage.setItem(ESPERA, JSON.stringify(v)); } catch {} };

function bloquear() {
  if (!cfg.clave) { document.documentElement.removeAttribute("data-bloqueada"); return; }
  bloqueada = true;
  document.documentElement.setAttribute("data-bloqueada", "");
  if (rafaga) terminarRafaga(); // apaga la cámara
  const d = $("#dlgBloqueo");
  $("#blqClave").value = ""; $("#blqClave").type = "password"; $("#blqError").textContent = "";
  if (!d.open) d.showModal();
  avisoEspera();
  setTimeout(() => $("#blqClave").focus(), 60);
}
function desbloquear() {
  bloqueada = false;
  document.documentElement.removeAttribute("data-bloqueada");
  $("#dlgBloqueo").close();
  moverIndicador();
  if (!cfg.bienvenida && !clientes.length && !$("#dlgBienvenida").open) $("#dlgBienvenida").showModal();
}
// No se cierra con Escape ni con el botón atrás
$("#dlgBloqueo").addEventListener("cancel", (e) => e.preventDefault());
$("#dlgBloqueo").addEventListener("close", () => { if (bloqueada) setTimeout(() => !$("#dlgBloqueo").open && $("#dlgBloqueo").showModal(), 0); });

let _esperaT;
function avisoEspera() {
  clearTimeout(_esperaT);
  const e = leerEspera(), falta = Math.ceil((e.hasta - Date.now()) / 1000);
  $("#blqEntrar").disabled = falta > 0;
  if (falta > 0) { $("#blqError").textContent = `Demasiados intentos. Espera ${falta} s.`; _esperaT = setTimeout(avisoEspera, 1000); }
  else if (/^Demasiados/.test($("#blqError").textContent)) $("#blqError").textContent = "";
}
$("#frmBloqueo").onsubmit = async (ev) => {
  ev.preventDefault();
  const e = leerEspera();
  if (Date.now() < e.hasta) return avisoEspera();
  const v = $("#blqClave").value;
  if (!v) { $("#blqError").textContent = "Escribe la contraseña."; return; }
  $("#blqEntrar").disabled = true;
  const ok = await claveCorrecta(v);
  $("#blqEntrar").disabled = false;
  if (ok) { guardarEspera({ n: 0, hasta: 0 }); desbloquear(); return; }
  e.n++;
  if (e.n >= 5) e.hasta = Date.now() + 30000 * 2 ** Math.min(e.n - 5, 5); // 30 s, 1 min, 2 min… hasta 16 min
  guardarEspera(e);
  $("#blqClave").value = ""; $("#blqClave").focus();
  $("#blqError").textContent = e.n >= 5 ? "" : `Contraseña incorrecta${e.n >= 3 ? `. Te quedan ${5 - e.n} intentos antes de esperar.` : "."}`;
  reanimar($("#blqCampo"), "sacude");
  avisoEspera();
};
$("#blqOlvide").onclick = async () => {
  if (!(await confirmar("Sin la contraseña no se puede entrar. La única salida es borrar todos los clientes y facturas de este equipo y luego restaurar un respaldo (Ajustes → Recibir datos o restaurar un respaldo). ¿Quieres borrar todo?", "Borrar todo", true))) return;
  if (!(await confirmar("¿Seguro? Esto no se puede deshacer. Si no tienes un respaldo, las facturas de este equipo se pierden.", "Sí, borrar todo", true))) return;
  try { if (DB.activo) await DB.borrarTodo(); } catch {}
  try { CLAVES.forEach((k) => localStorage.removeItem(k)); localStorage.removeItem("f606_con_clave"); localStorage.removeItem(ESPERA); } catch {}
  location.reload();
};

// Al volver a la app después del tiempo elegido, se bloquea
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { ocultaDesde = Date.now(); return; }
  if (cfg.clave && !bloqueada && ocultaDesde && Date.now() - ocultaDesde > (cfg.autoBloqueo || 5) * 60000) bloquear();
  ocultaDesde = 0;
});

// ---------- Crear, cambiar o quitar ----------
// modo: "crear" | "cambiar" | "quitar". primeraVez: la pregunta al entrar (con "Ahora no").
function pedirClave(modo, primeraVez = false, alResponder = null) {
  return new Promise((res) => {
    const d = $("#dlgClave"), f = $("#frmClave");
    f.reset(); $("#clvError").textContent = ""; pintarFuerza("");
    f.querySelectorAll("input").forEach((i) => (i.type = "password"));
    $("#clvTitulo").textContent = { crear: primeraVez ? "Protege la app con una contraseña" : "Crear contraseña", cambiar: "Cambiar contraseña", quitar: "Quitar la contraseña" }[modo];
    $("#clvIntro").textContent = { crear: "Se pedirá cada vez que abras la app, para que nadie más vea los datos de tus clientes.", cambiar: "", quitar: "La app se abrirá sin pedir nada." }[modo];
    $("#clvIntro").hidden = modo === "cambiar";
    $("#clvCampoActual").hidden = modo === "crear";
    $("#clvCampoNueva").hidden = $("#clvCampoRepetir").hidden = $("#clvNota").hidden = modo === "quitar";
    $("#clvCancelar").textContent = primeraVez ? "Ahora no" : "Cancelar";
    $("#clvOk").textContent = modo === "quitar" ? "Quitar" : primeraVez ? "Crear contraseña" : "Guardar";
    $("#clvOk").style.background = modo === "quitar" ? "var(--rojo)" : "";
    let hecho = false;
    const fin = (v) => { if (hecho) return; hecho = true; if (d.open) d.close(); res(v); };
    $("#clvCancelar").onclick = () => { if (alResponder) alResponder(); fin(false); };
    d.onclose = () => fin(false);
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = (m, campo) => { $("#clvError").textContent = m; if (campo) { reanimar(f[campo].closest(".clave-campo"), "sacude"); f[campo].focus(); } };
      if (modo !== "crear" && !(await claveCorrecta(f.actual.value))) return err("La contraseña actual no es correcta.", "actual");
      if (modo === "quitar") { cfg.clave = null; guardarTodo(); marcarConClave(); fin(true); return; }
      const nueva = f.nueva.value;
      if (nueva.length < 4) return err("Usa al menos 4 caracteres.", "nueva");
      if (nueva !== f.repetir.value) return err("Las dos contraseñas no son iguales.", "repetir");
      $("#clvOk").disabled = true;
      cfg.clave = await nuevaHuella(nueva);
      $("#clvOk").disabled = false;
      if (!cfg.autoBloqueo) cfg.autoBloqueo = 5;
      if (alResponder) alResponder();
      guardarTodo(); marcarConClave(); fin(true);
    };
    d.showModal();
    setTimeout(() => (modo === "crear" ? f.nueva : f.actual).focus(), 60);
  });
}
// Barrita de qué tan fuerte es la contraseña (solo orientativa)
function pintarFuerza(v) {
  const p = !v ? 0 : Math.min(4, (v.length >= 4) + (v.length >= 8) + (/\d/.test(v) && /[a-z]/i.test(v)) + (/[^a-z0-9]/i.test(v) || v.length >= 12));
  $("#clvFuerza").dataset.p = p;
}
$("#frmClave").nueva.addEventListener("input", (e) => pintarFuerza(e.target.value));

function pintarSeguridad() {
  const con = !!cfg.clave;
  $("#claveTit").textContent = con ? "Cambiar contraseña" : "Crear contraseña";
  $("#claveTxt").textContent = con ? "La app pide la contraseña al abrirse" : hayCripto() ? "Pide una contraseña al abrir la app" : "Disponible solo con la app publicada (https)";
  $("#btnClave").disabled = !hayCripto();
  ["#filaAutoBloqueo", "#btnBloquear", "#btnQuitarClave"].forEach((s) => ($(s).hidden = !con));
  $("#selAutoBloqueo").value = String(cfg.autoBloqueo || 5);
}
$("#btnClave").onclick = async () => { const con = !!cfg.clave; if (await pedirClave(con ? "cambiar" : "crear")) { renderAjustes(); toast(con ? "Contraseña cambiada" : "Contraseña creada"); } };
$("#btnQuitarClave").onclick = async () => { if (await pedirClave("quitar")) { renderAjustes(); toast("Contraseña quitada"); } };
$("#btnBloquear").onclick = () => bloquear();
$("#selAutoBloqueo").onchange = (e) => { cfg.autoBloqueo = +e.target.value; guardarTodo(); };

(async function iniciar() {
  const d = await cargarDatos();
  cfg = Object.assign(cfg, d.f606_cfg || {});
  clientes = d.f606_clientes || [];
  facturas = d.f606_facturas || [];
  sup = d.f606_suplidores || {};
  clienteId = d.f606_cliente || null;
  borradas = d.f606_borradas || {};
  periodo = d.f606_periodo || perDefecto();
  // Las facturas guardadas antes de la v12 estaban en el mes en que se subieron: se pasan al mes de su fecha
  if (alinearPeriodos(facturas)) guardarTodo();
  // Migración desde la versión de un solo usuario
  if (!clientes.length && facturas.length) {
    const c = nuevoCliente({ nombre: "Mi empresa", rnc: cfg.rnc || "" });
    clientes.push(c); facturas.forEach((f) => (f.clienteId = c.id)); clienteId = c.id;
  }
  guardarTodo();
  aplicarTema();
  pintarPeriodo();
  irA();
  window.__f606listo = true;
  marcarConClave();
  if (cfg.clave) bloquear();
  else {
    document.documentElement.removeAttribute("data-bloqueada");
    // Al entrar por primera vez a esta versión, ofrece crear la contraseña (una sola vez; luego queda en Ajustes)
    // Se marca como ofrecida solo cuando la persona responde (si la app se recarga sola al actualizarse, se vuelve a ofrecer)
    if (!cfg.claveOfrecida && hayCripto()) {
      const r = await pedirClave("crear", true, () => { cfg.claveOfrecida = true; guardarTodo(); });
      if (r) toast("Contraseña creada");
    }
  }
  // Con contraseña, la bienvenida espera a que se desbloquee (nunca se pone encima de la pantalla de bloqueo)
  if (!bloqueada && !cfg.bienvenida && !clientes.length) $("#dlgBienvenida").showModal();
  // Pedir que el navegador no borre los datos (en apps instaladas casi siempre lo concede)
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
})().catch((e) => pantallaError(e && e.message ? e.message : e));
