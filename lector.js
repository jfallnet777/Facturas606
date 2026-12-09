"use strict";
// Lectura de facturas SIN IA:
//   1) Código QR de la factura electrónica (e-CF)  → BarcodeDetector nativo, ZXing (zxing-wasm) o jsQR (código abierto)
//   2) OCR del texto impreso                       → Tesseract.js (código abierto) + reglas
//   3) PDF con texto                               → pdf.js (código abierto), sin OCR
// Las librerías vienen sueltas junto a la app (funcionan sin internet). Si faltan, se bajan de jsDelivr.

const LIB = {
  zxing: ["zxing-reader.js", "https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.8/dist/iife/reader/index.js"],
  jsqr: ["jsQR.js", "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js"],
  tesseract: ["tesseract.min.js", "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"],
  pdfjs: ["pdf.min.js", "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js"],
  pdfworker: ["pdf.worker.min.js", "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js"],
};
// Todo lo que hace falta para leer sin internet (el service worker lo guarda al usarlo o al precargar)
const ARCHIVOS_LIB = ["zxing-reader.js", "zxing_reader.wasm", "jsQR.js", "tesseract.min.js", "tesseract-worker.min.js",
  "tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js",
  "spa.traineddata.gz", "pdf.min.js", "pdf.worker.min.js"];
const absURL = (p) => new URL(p, document.baseURI).href;
const _origenLib = {};
async function cargarLib(nombre) {
  const [local, cdn] = LIB[nombre];
  try { await cargarScript(local); _origenLib[nombre] = "local"; }
  catch { await cargarScript(cdn); _origenLib[nombre] = "cdn"; }
}
async function precargarLibs(onProgreso) {
  let i = 0;
  for (const a of ARCHIVOS_LIB) {
    const r = await fetch(a, { cache: "no-cache" });
    if (!r.ok) throw new Error("Falta " + a);
    await r.arrayBuffer();
    if (onProgreso) onProgreso(++i / ARCHIVOS_LIB.length);
  }
}

const _scripts = {};
function cargarScript(url) {
  if (!_scripts[url]) {
    _scripts[url] = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = url; s.onload = res;
      s.onerror = () => { delete _scripts[url]; rej(new Error("No se pudo descargar una librería. ¿Hay internet?")); };
      document.head.appendChild(s);
    });
  }
  return _scripts[url];
}

// ============ QR ============
// Orden: lector nativo del celular (Android) → ZXing (el mismo motor de las apps de escáner, muy bueno con
// fotos borrosas, chicas o torcidas) → jsQR como último recurso.
let _detector;
async function detectorNativo() {
  if (_detector !== undefined) return _detector;
  _detector = null;
  try {
    if ("BarcodeDetector" in window && (await BarcodeDetector.getSupportedFormats()).includes("qr_code"))
      _detector = new BarcodeDetector({ formats: ["qr_code"] });
  } catch {}
  return _detector;
}

let _zx;
async function motorZXing() {
  if (_zx !== undefined) return _zx;
  try {
    await cargarLib("zxing");
    const local = _origenLib.zxing === "local";
    await ZXingWASM.prepareZXingModule({
      overrides: { locateFile: (p, pre) => p.endsWith(".wasm") ? (local ? absURL(p) : `https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.8/dist/reader/${p}`) : pre + p },
      fireImmediately: true,
    });
    _zx = ZXingWASM;
  } catch { _zx = null; }
  return _zx;
}
const OPC_RAPIDO = { formats: ["QRCode"], tryHarder: false, tryRotate: false, tryInvert: false, tryDownscale: true, maxNumberOfSymbols: 4 };
const OPC_FUERTE = { formats: ["QRCode"], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, tryDenoise: true, maxNumberOfSymbols: 4 };
async function leerZX(imgData, fuerte) {
  const zx = await motorZXing(); if (!zx) return [];
  try { return (await zx.readBarcodes(imgData, fuerte ? OPC_FUERTE : OPC_RAPIDO)).filter((r) => r.isValid && r.text).map((r) => r.text); }
  catch { return []; }
}

// Entre varios QR de la misma foto, se queda con el de la factura electrónica
const elegirQR = (textos) => textos.find((x) => interpretarQR(x)) || textos[0] || null;

function recorte(src, x, y, w, h, max) {
  const k = Math.min(3, max / Math.max(w, h)); // los QR chiquitos se agrandan
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = k < 1;
  ctx.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
}
// Partes de la foto donde suele estar el QR (en el e-CF impreso va abajo)
function zonas(W, H) {
  const z = [[0, 0, W, H]];
  z.push([0, H / 2, W, H / 2], [0, 0, W, H / 2]);
  for (const [fx, fy] of [[0, 0], [.5, 0], [0, .5], [.5, .5]]) z.push([W * fx, H * fy, W / 2, H / 2]);
  z.push([W * .2, H * .2, W * .6, H * .6]);
  return z;
}
/** Busca el QR de una foto o PDF. Devuelve el texto o null. */
async function buscarQR(canvas) {
  const det = await detectorNativo();
  if (det) {
    try { const r = await det.detect(canvas); const q = elegirQR(r.map((x) => x.rawValue)); if (q && interpretarQR(q)) return q; } catch {}
  }
  const W = canvas.width, H = canvas.height;
  let primero = null;
  if (await motorZXing()) {
    for (const [x, y, w, h] of zonas(W, H)) {
      const q = elegirQR(await leerZX(recorte(canvas, x, y, w, h, 2000), true));
      if (q && interpretarQR(q)) return q;
      primero = primero || q;
    }
  }
  await cargarLib("jsqr");
  for (const [x, y, w, h] of zonas(W, H)) {
    for (const max of [1400, 2200]) {
      const img = recorte(canvas, x, y, w, h, max);
      const r = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
      if (r && r.data && interpretarQR(r.data)) return r.data;
      primero = primero || (r && r.data);
    }
  }
  return primero;
}

/** Interpreta el contenido del QR de un e-CF de la DGII.
 *  Ej.: https://ecf.dgii.gov.do/ecf/ConsultaTimbre?RncEmisor=…&RncComprador=…&ENCF=E31…&FechaEmision=dd-mm-aaaa&MontoTotal=…&FechaFirma=…&CodigoSeguridad=…
 *  (las de consumo menores de RD$250,000 usan ConsultaTimbreFC, sin comprador ni fecha). El QR no trae el nombre del suplidor. */
function interpretarQR(texto) {
  const p = {};
  const limpio = String(texto || "").trim().replace(/&amp;/gi, "&");
  try {
    const u = new URL(limpio);
    u.searchParams.forEach((v, k) => (p[k.toLowerCase()] = v.trim()));
  } catch {
    // No es URL: intentar pares clave=valor sueltos
    limpio.replace(/([A-Za-z]+)=([^&\s|;]+)/g, (_, k, v) => { try { p[k.toLowerCase()] = decodeURIComponent(v); } catch { p[k.toLowerCase()] = v; } });
  }
  const encf = (p.encf || p.ncf || p.e_ncf || "").toUpperCase().replace(/\s/g, "");
  const rnc = soloDig(p.rncemisor || p.rnc || "");
  if (!/^E\d{12}$/.test(encf) && !/^B\d{10}$/.test(encf)) { if (!(encf && rnc)) return null; }
  if (rnc && !(rnc.length === 9 || rnc.length === 11)) return null;
  return {
    origen: "QR",
    rnc,
    rncComprador: soloDig(p.rnccomprador || ""),
    ncf: encf,
    fecha: fechaISO(p.fechaemision || ""),
    total: aNum(p.montototal || ""),
    codigoSeguridad: p.codigoseguridad || "",
    qrUrl: /^https?:/i.test(limpio) ? limpio : "",
  };
}
// ============ Imágenes / PDF → canvas ============
function escalar(src, max) {
  const w = src.width, h = src.height, k = Math.min(1, max / Math.max(w, h));
  if (k === 1 && src instanceof HTMLCanvasElement) return src;
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c;
}

async function imagenACanvas(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    src = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("No se pudo abrir la imagen (¿formato HEIC?)."));
      i.src = URL.createObjectURL(file);
    });
  }
  const c = document.createElement("canvas");
  c.width = src.width; c.height = src.height;
  c.getContext("2d").drawImage(src, 0, 0);
  return c;
}

async function pdfACanvasYTexto(file) {
  await cargarLib("pdfjs");
  pdfjsLib.GlobalWorkerOptions.workerSrc = _origenLib.pdfjs === "local" ? absURL(LIB.pdfworker[0]) : LIB.pdfworker[1];
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const pag = await pdf.getPage(1);
  const vp = pag.getViewport({ scale: 2.5 });
  const c = document.createElement("canvas");
  c.width = vp.width; c.height = vp.height;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  await pag.render({ canvasContext: ctx, viewport: vp }).promise;
  // Reconstruir líneas a partir de las posiciones del texto
  const tc = await pag.getTextContent();
  const filas = [];
  for (const it of tc.items) {
    if (!it.str.trim()) continue;
    const y = it.transform[5], x = it.transform[4];
    let f = filas.find((r) => Math.abs(r.y - y) < 3);
    if (!f) filas.push((f = { y, items: [] }));
    f.items.push({ x, s: it.str });
  }
  filas.sort((a, b) => b.y - a.y);
  const texto = filas.map((f) => f.items.sort((a, b) => a.x - b.x).map((i) => i.s).join("  ")).join("\n");
  return { canvas: c, texto };
}

// ============ OCR ============
let _worker;
async function ocr(canvas, onProgreso) {
  await cargarLib("tesseract");
  if (!_worker) {
    const opciones = { logger: (m) => { if (m.status === "recognizing text" && _worker._cb) _worker._cb(m.progress); } };
    if (_origenLib.tesseract === "local") Object.assign(opciones, {
      workerPath: absURL("tesseract-worker.min.js"),
      corePath: absURL("./"), // Tesseract le agrega el nombre del archivo del núcleo
      langPath: absURL("./").replace(/\/$/, ""), // Tesseract le agrega "/spa.traineddata.gz"
    });
    _worker = Tesseract.createWorker("spa", 1, opciones);
    _worker.catch(() => { _worker = null; });
  }
  const w = await _worker;
  _worker._cb = onProgreso;
  const r = await w.recognize(prepararParaOCR(canvas));
  return r.data.text;
}

function prepararParaOCR(src) {
  // Escala de grises + contraste: mejora mucho los recibos térmicos
  const c = escalar(src, 2200);
  const out = document.createElement("canvas");
  out.width = c.width; out.height = c.height;
  const ctx = out.getContext("2d");
  ctx.drawImage(c, 0, 0);
  const img = ctx.getImageData(0, 0, out.width, out.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    g = Math.max(0, Math.min(255, (g - 128) * 1.5 + 140));
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

// ============ Reglas para sacar datos del texto ============
function soloDig(s) { return String(s || "").replace(/\D/g, ""); }

function aNum(s) {
  s = String(s).replace(/[^\d.,-]/g, "");
  if (!s) return 0;
  const ultComa = s.lastIndexOf(","), ultPunto = s.lastIndexOf(".");
  if (ultComa > ultPunto && s.length - ultComa === 3) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const x = parseFloat(s);
  return isNaN(x) ? 0 : Math.round(x * 100) / 100;
}

function fechaISO(s) {
  s = String(s).trim();
  let m = s.match(/(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return armarFecha(m[1], m[2], m[3]);
  m = s.match(/(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
  if (m) return armarFecha(m[3].length === 2 ? "20" + m[3] : m[3], m[2], m[1]);
  return "";
}
function armarFecha(a, me, d) {
  const mm = +me, dd = +d;
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || +a < 2000 || +a > 2100) return "";
  return `${a}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

// Montos: exigimos 2 decimales para no confundir con RNC, teléfonos, etc.
function montosDeLinea(linea) {
  const limpia = linea.replace(/\d+(?:[.,]\d+)?\s*%/g, " ");
  const re = /-?\d{1,3}(?:[,. ]\d{3})*[.,]\d{2}(?!\d)|-?\d+[.,]\d{2}(?!\d)/g;
  return (limpia.match(re) || []).map((x) => aNum(x.replace(/ /g, "")));
}

function montoEtiquetado(lineas, i) {
  let m = montosDeLinea(lineas[i]);
  if (!m.length && lineas[i + 1] !== undefined) m = montosDeLinea(lineas[i + 1]);
  return m.length ? m[m.length - 1] : null;
}

function corregirNCF(tok) {
  // Corrige confusiones típicas del OCR en la parte numérica
  return tok.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/S/g, "5").replace(/Z/g, "2");
}

function buscarNCFs(texto) {
  const res = [];
  const re = /\b([BE8])\s?-?\s?([0-9OoIl|SZ]{2})\s?-?\s?([0-9OoIl|SZ]{8,10})\b/g;
  let m;
  while ((m = re.exec(texto.toUpperCase()))) {
    let letra = m[1], tipo = corregirNCF(m[2]), sec = corregirNCF(m[3]);
    if (letra === "8") letra = "B";
    const ncf = letra + tipo + sec;
    const ok = (letra === "B" && sec.length === 8 && /^(01|02|03|04|11|12|13|14|15|17)$/.test(tipo)) ||
               (letra === "E" && sec.length === 10 && /^(31|32|33|34|41|43|44|45|47)$/.test(tipo));
    if (ok) res.push({ ncf, pos: m.index });
  }
  return res;
}

function extraerDeTexto(texto, rncPropio) {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const LU = lineas.map((l) => l.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
  const out = { origen: "OCR", rnc: "", rncComprador: "", ncf: "", ncfMod: "", fecha: "", subtotal: 0, itbis: 0, itbisLeido: false, propina: 0, total: 0, itbisRet: 0, suplidor: "" };

  // --- NCF ---
  const ncfs = [];
  lineas.forEach((l, i) => buscarNCFs(l).forEach((n) => ncfs.push({ ...n, mod: /MODIFIC|AFECTA|REFERENCIA/.test(LU[i]) })));
  const principal = ncfs.find((n) => !n.mod) || ncfs[0];
  if (principal) out.ncf = principal.ncf;
  const mod = ncfs.find((n) => n.mod && n.ncf !== out.ncf);
  if (mod) out.ncfMod = mod.ncf;

  // --- RNC / cédula del suplidor ---
  const candidatos = [];
  const reId = /\b(\d{3}[- ]?\d{7}[- ]?\d|\d[- ]?\d{2}[- ]?\d{5}[- ]?\d)\b/g;
  LU.forEach((l, i) => {
    const etiquetada = /\bRNC\b|R\.N\.C|CEDULA|\bCED\b|\bC\.?I\.?\b/.test(l);
    const cliente = /CLIENTE|COMPRADOR|ADQUIRIENTE|COMPRA DE|FACTURAR A/.test(l);
    const fuentes = [l]; if (etiquetada && !reId.test(l)) fuentes.push(LU[i + 1] || "");
    reId.lastIndex = 0;
    for (const f of fuentes) {
      let m; reId.lastIndex = 0;
      while ((m = reId.exec(f))) {
        const d = soloDig(m[1]);
        if ((d.length === 9 || d.length === 11) && d !== rncPropio)
          candidatos.push({ d, etiquetada, cliente, i });
      }
    }
  });
  const elegido = candidatos.find((c) => c.etiquetada && !c.cliente) ||
                  candidatos.find((c) => !c.cliente && c.i < lineas.length / 3);
  if (elegido) out.rnc = elegido.d;
  // RNC del comprador, si es distinto al del cliente (el del cliente se descarta arriba)
  const comprador = candidatos.find((c) => c.cliente && c.d !== out.rnc);
  if (comprador) out.rncComprador = comprador.d;

  // --- Nombre del suplidor ---
  out.suplidor = nombreSuplidor(lineas, LU, elegido ? elegido.i : -1);

  // --- Fecha (evitar "válido hasta" / vencimiento del NCF) ---
  const fechas = [];
  LU.forEach((l, i) => {
    const malas = /VENC|VALID|HASTA|EXPIRA/.test(l);
    const re = /(\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2}|\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4})/g;
    let m;
    while ((m = re.exec(l))) { const f = fechaISO(m[1]); if (f) fechas.push({ f, conEtiqueta: /FECHA/.test(l), malas, i }); }
  });
  const hoyISO = new Date().toISOString().slice(0, 10);
  const fOk = fechas.filter((x) => !x.malas && x.f <= hoyISO);
  out.fecha = (fOk.find((x) => x.conEtiqueta) || fOk[0] || {}).f || "";

  // --- Montos ---
  let itbisTotal = null, itbisUlt = null, totales = [];
  const subPartes = [];
  LU.forEach((l, i) => {
    if (/DESCUENTO|CAMBIO|EFECTIVO RECIB|DEVUELTA|PAGADO CON/.test(l)) return;
    if (/ITBIS|I\.T\.B\.I\.S|\bIVA\b/.test(l)) {
      const v = montoEtiquetado(LU, i);
      if (v == null) return;
      if (/RETENID/.test(l)) out.itbisRet = v;
      else if (/TOTAL/.test(l)) itbisTotal = v;
      else itbisUlt = v;
      return;
    }
    if (/SUB\s*-?\s*TOTAL/.test(l)) {
      const v = montoEtiquetado(LU, i); if (v == null) return;
      if (/GRAVAD|EXENT/.test(l)) subPartes.push(v); else out.subtotal = v; // los e-CF traen gravado y exento por separado
      return;
    }
    if (/PROPINA|LEY\s*10|10\s*%\s*(DE\s*)?(LEY|SERV)|SERVICIO\s*10|CARGO\s*(POR\s*)?SERVICIO/.test(l)) {
      const v = montoEtiquetado(LU, i); if (v != null) out.propina = v; return;
    }
    if (/\bTOTAL\b|A PAGAR|NETO|MONTO TOTAL/.test(l) && !/ARTICULO|ITEMS|CANT|UNIDADES|LINEAS/.test(l)) {
      const v = montoEtiquetado(LU, i); if (v != null) totales.push(v);
    }
  });
  out.itbis = itbisTotal != null ? itbisTotal : itbisUlt != null ? itbisUlt : 0;
  out.itbisLeido = itbisTotal != null || itbisUlt != null;
  out.total = totales.length ? Math.max(...totales) : 0;
  if (!out.subtotal && subPartes.length) out.subtotal = Math.round(subPartes.reduce((s, v) => s + v, 0) * 100) / 100;
  if (!out.subtotal && out.total) {
    const s = Math.round((out.total - out.itbis - out.propina) * 100) / 100;
    if (s > 0) out.subtotal = s;
  }
  return out;
}

// Nombre del suplidor: se puntúa cada línea de arriba. Gana la que dice "Razón social",
// la que lleva SRL / SA / SAS / EIRL, o la que está pegada a la línea del RNC del emisor.
// Se descartan títulos ("Factura de Crédito Fiscal Electrónica"), direcciones, teléfonos, correos y el bloque del cliente.
const NO_NOMBRE = /FACTURA|CREDITO FISCAL|ELECTRONIC|COMPROBANTE|CONSUMO|\bE-?CF\b|\bNCF\b|\bRNC\b|CEDULA|FECHA|\bTEL|\bFAX\b|WWW|HTTP|@|\.COM\b|CALLE|\bC\/|\bAV\b|AVENIDA|AVE\.|SECTOR|\bKM\b|ESQ|NO\.\s*\d|#\s*\d|SANTO DOMINGO|SANTIAGO|REP\.?\s*DOM|REPUBLICA|DIRECCION|CLIENTE|COMPRADOR|RAZON SOCIAL DEL COMPRADOR|VENDEDOR|CAJER|SUCURSAL|HORA|ORIGINAL|COPIA|PAGINA|VALIDA|VENCE|TOTAL|ITBIS|SUBTOTAL|DESCRIPCION|CANT/;
const SOCIEDAD = /\b(S\.?\s?R\.?\s?L|S\.?\s?A\.?\s?S|S\.?\s?A|E\.?\s?I\.?\s?R\.?\s?L|C\s?X\s?A|C\.\s?POR\s?A|LTD|INC|CORP|GROUP|GRUPO|DISTRIBUIDORA|FARMACIA|SUPERMERCADO|FERRETERIA|COLMADO|INVERSIONES|COMERCIAL|SERVICIOS|CONSTRUCTORA|TIENDA|HOTEL|RESTAURANTE|CLINICA|BANCO|IMPORTADORA|INDUSTRIA)\b/;
function nombreSuplidor(lineas, LU, iRnc) {
  const limpiar = (s) => s.replace(/^(RAZ[OÓ]N SOCIAL|NOMBRE COMERCIAL|EMISOR|NOMBRE)\s*(DEL\s*)?(EMISOR)?\s*[:.\-]\s*/i, "").replace(/\s{2,}.*$/, "").replace(/[|*_=~]+/g, " ").trim().slice(0, 70);
  // 1) Etiqueta explícita
  for (let i = 0; i < LU.length; i++) {
    if (/RAZON SOCIAL|NOMBRE COMERCIAL|EMISOR\s*:/.test(LU[i]) && !/COMPRADOR|CLIENTE/.test(LU[i])) {
      let v = limpiar(lineas[i]);
      if (!/[A-Za-zÁÉÍÓÚÑ]{3,}/.test(v) || /^(RAZ|NOMBRE|EMISOR)/i.test(v)) v = limpiar(lineas[i + 1] || "");
      if (/[A-Za-zÁÉÍÓÚÑ]{3,}/.test(v) && !NO_NOMBRE.test(v.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, ""))) return v;
    }
  }
  // 2) Puntaje en la parte de arriba (antes del bloque del cliente)
  const finCab = LU.findIndex((l, i) => i > 0 && /CLIENTE|COMPRADOR|DESCRIPCION|CANT/.test(l));
  const hasta = Math.min(finCab > 0 ? finCab : 12, 12);
  let mejor = null;
  for (let i = 0; i < hasta; i++) {
    const l = LU[i], letras = (l.match(/[A-ZÑ]/g) || []).length, digitos = (l.match(/\d/g) || []).length;
    if (letras < 3 || digitos > letras || NO_NOMBRE.test(l)) continue;
    let pts = 10 - i;                         // más arriba, mejor
    if (SOCIEDAD.test(l)) pts += 8;
    if (iRnc >= 0 && (i === iRnc - 1 || i === iRnc - 2)) pts += 6; // justo encima del RNC del emisor
    if (lineas[i] === lineas[i].toUpperCase()) pts += 2;          // los nombres suelen ir en mayúsculas
    if (l.length < 4 || l.length > 60) pts -= 5;
    if (!mejor || pts > mejor.pts) mejor = { pts, i };
  }
  return mejor ? limpiar(lineas[mejor.i]) : "";
}

// ============ QR + texto de la misma factura ============
// El QR trae el total pero no el ITBIS. Si el texto (PDF u OCR) trae un total que cuadra con el del QR
// y un ITBIS creíble, se usa ese ITBIS; si no, queda como estimado para confirmarlo.
function combinarQRyTexto(q, t) {
  const out = Object.assign({}, q, { itbisEstimado: true });
  if (!t) return out;
  if (!out.suplidor && t.suplidor) out.suplidor = t.suplidor;
  if (!out.fecha && t.fecha) out.fecha = t.fecha;
  if (!out.rncComprador && t.rncComprador) out.rncComprador = t.rncComprador;
  const tot = q.total, r = (x) => Math.round(x * 100) / 100;
  const cuadra = (x) => x > 0 && Math.abs(x - tot) <= 1;
  const base = r(tot - t.itbis - t.propina);
  if (tot && t.itbisLeido && (cuadra(t.total) || cuadra(r(t.subtotal + t.itbis + t.propina))) && base > 0 && t.itbis <= base * 0.185) {
    out.itbis = t.itbis; out.propina = t.propina; out.subtotal = base; out.itbisEstimado = false;
  }
  return out;
}

// ============ Escáner QR en vivo con la cámara ============
// La cámara queda abierta durante toda la ráfaga; solo se busca cuando buscando() es verdadero.
// Devuelve controles: parar(), linterna(on), zoom(nivel) y lo que el teléfono permite (puedeLinterna, zoomMax).
async function escanerEnVivo(video, alDetectar, { vivo, buscando, alInvalido } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
  });
  video.srcObject = stream;
  await video.play();
  const pista = stream.getVideoTracks()[0];
  const cap = (pista.getCapabilities && pista.getCapabilities()) || {};
  // Enfoque continuo: clave para leer QR de cerca
  if (cap.focusMode && cap.focusMode.includes("continuous")) pista.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
  const det = await detectorNativo();
  const zx = det ? null : await motorZXing();
  if (!det && !zx) await cargarLib("jsqr");
  const c = document.createElement("canvas"), ctx = c.getContext("2d", { willReadFrequently: true });
  let parado = false, vuelta = 0, ultimoMalo = "";
  const parar = () => { if (parado) return; parado = true; stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
  // Cuadro del centro (donde está la mira), a buena resolución; cada tanto, la imagen completa
  const cuadro = (completo) => {
    const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return null;
    const lado = completo ? Math.max(vw, vh) : Math.min(vw, vh) * 0.75;
    const w = completo ? vw : lado, h = completo ? vh : lado;
    const k = Math.min(1, (completo ? 1100 : 900) / Math.max(w, h));
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    ctx.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height);
  };
  const leer = async () => {
    if (det) return elegirQR((await det.detect(video)).map((r) => r.rawValue));
    const img = cuadro(vuelta % 3 === 2); if (!img) return null;
    if (zx) return elegirQR(await leerZX(img, vuelta % 4 === 3));
    const r = window.jsQR(img.data, img.width, img.height, { inversionAttempts: vuelta % 2 ? "attemptBoth" : "dontInvert" });
    return r && r.data;
  };
  const siguiente = () => {
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => setTimeout(ciclo, 40));
    else setTimeout(ciclo, 90);
  };
  const ciclo = async () => {
    if (parado) return;
    if (vivo && !vivo()) return parar();
    if (buscando && !buscando()) return setTimeout(ciclo, 150);
    vuelta++;
    try {
      const valor = await leer();
      if (valor) {
        if (interpretarQR(valor)) { alDetectar(valor); }
        else if (valor !== ultimoMalo) { ultimoMalo = valor; if (alInvalido) alInvalido(valor); }
      }
    } catch {}
    siguiente();
  };
  ciclo();
  return {
    parar,
    get activo() { return !parado; },
    puedeLinterna: !!cap.torch,
    zoomMax: cap.zoom ? Math.min(cap.zoom.max, 4) : 0,
    zoomMin: cap.zoom ? cap.zoom.min : 1,
    linterna: (on) => pista.applyConstraints({ advanced: [{ torch: !!on }] }).catch(() => {}),
    zoom: (z) => pista.applyConstraints({ advanced: [{ zoom: z }] }).catch(() => {}),
  };
}
if (typeof module !== "undefined") module.exports = { extraerDeTexto, nombreSuplidor, interpretarQR, combinarQRyTexto, aNum, fechaISO, buscarNCFs };
