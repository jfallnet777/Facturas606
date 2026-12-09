"use strict";
// Reglas del Formato 606 (DGII). Solo cálculos y validaciones: no toca la pantalla.
// Lo usan app.js y las pruebas (pruebas.html y pruebas-correr.js).
// Necesita catalogos.js cargado antes.

// ---------- Números y textos ----------
const n = (v) => { const x = parseFloat(v); return isNaN(x) ? 0 : Math.round(x * 100) / 100; };
const r2 = (x) => Math.round(x * 100) / 100;
const soloDigitos = (s) => String(s || "").replace(/\D/g, "");
const yyyymmdd = (d) => (d || "").replace(/-/g, "");

// ---------- Comprobantes ----------
// e-CF: E + tipo (2) + secuencia (10). La serie B (papel) se acepta solo para facturas viejas.
const RE_ECF = /^E(31|32|33|34|41|43|44|45|47)\d{10}$/;
const RE_NCF = /^B(01|02|03|04|11|12|13|14|15|17)\d{8}$/;
const esNotaCredDeb = (ncf) => /^(E33|E34|B03|B04)/.test(String(ncf || "").toUpperCase());
const tipoComprobante = (ncf) => {
  const s = String(ncf || "").toUpperCase();
  return RE_ECF.test(s) ? { cod: s.slice(0, 3), nombre: TIPOS_ECF[s.slice(0, 3)], papel: false }
    : RE_NCF.test(s) ? { cod: s.slice(0, 3), nombre: "Comprobante en papel", papel: true } : null;
};

// ---------- Montos ----------
const totalFactura = (f) => n(f.servicios) + n(f.bienes) + n(f.itbis) + n(f.propina) + n(f.isc) + n(f.otros);

// Casilla 15, según el instructivo de la DGII (Llenado y Envío Formato 606, julio 2025):
// "Resulta al restar el valor del campo ITBIS Facturado menos el valor del campo ITBIS llevado al Costo".
// No se restan el ITBIS retenido ni el sujeto a proporcionalidad (ese se distribuye en el Anexo A del IT-1).
const itbisPorAdelantar = (f) => Math.max(0, r2(n(f.itbis) - n(f.itbisCosto)));
// Pagos al exterior: la DGII pide poner en la casilla 1 el mismo RNC del encabezado (el del cliente).
const esPagoExterior = (ncf) => /^(E47|B17)/.test(String(ncf || "").toUpperCase());

// Desglose a partir del total. modo: "18" (ITBIS incluido), "18p" (ITBIS + 10 % de ley), "ex" (exento).
function desglose(total, modo, destino, otros = 0) {
  const t = n(total) - n(otros);
  let base, itbis = 0, propina = 0;
  if (modo === "ex") base = t;
  else if (modo === "18p") { base = r2(t / 1.28); itbis = r2(base * 0.18); propina = r2(t - base - itbis); }
  else { base = r2(t / 1.18); itbis = r2(t - base); }
  return { bienes: destino === "bienes" ? base : 0, servicios: destino === "servicios" ? base : 0, itbis, propina };
}

// Con el ITBIS escrito a mano (por ejemplo, una factura con productos exentos y gravados)
function desgloseConItbis(total, itbis, propina, destino, otros = 0) {
  const base = Math.max(0, r2(n(total) - n(otros) - n(itbis) - n(propina)));
  return { bienes: destino === "bienes" ? base : 0, servicios: destino === "servicios" ? base : 0, itbis: n(itbis), propina: n(propina) };
}

// ---------- Validación ----------
// ctx: { cliente, esDuplicada(f) }. Devuelve [{ campo, msg }]. Cualquier aviso deja la factura "por revisar".
function validar(f, ctx = {}) {
  const a = [], add = (campo, msg) => a.push({ campo, msg });
  const cl = ctx.cliente || null;
  const rnc = soloDigitos(f.rnc);
  if (!rnc) add("rnc", "Falta el RNC o la cédula del suplidor.");
  else if (!(rnc.length === 9 || rnc.length === 11)) add("rnc", "El RNC lleva 9 dígitos y la cédula 11.");
  else if ((rnc.length === 9 && f.tipoId !== "1") || (rnc.length === 11 && f.tipoId !== "2")) add("rnc", "El tipo de ID no coincide con la cantidad de dígitos.");
  const ncf = String(f.ncf || "").toUpperCase();
  if (esPagoExterior(ncf)) {
    if (rnc && cl && cl.rnc && rnc !== cl.rnc) add("rnc", `En pagos al exterior (E47) va el RNC del cliente: ${cl.rnc}.`);
    // Manual DGII (feb. 2026): el de pagos al exterior no lleva estas casillas
    const sobran = [["itbisRet", "ITBIS retenido"], ["itbisProp", "proporcionalidad"], ["itbisCosto", "ITBIS al costo"],
      ["isrPerc", "ISR percibido"], ["isc", "selectivo"], ["otros", "otros impuestos"], ["propina", "propina"]]
      .filter(([k]) => n(f[k]) > 0).map(([, t]) => t);
    if (sobran.length) add("general", `En pagos al exterior (E47) no se llenan: ${sobran.join(", ")}.`);
  } else if (rnc && cl && rnc === cl.rnc) add("rnc", "Es el RNC del cliente. Pon el del suplidor.");

  const tipo = tipoComprobante(ncf);
  if (!ncf) add("ncf", "Falta el e-NCF.");
  else if (!tipo) add("ncf", "Formato inválido: el e-NCF es E + 12 dígitos (ej. E310000000123).");
  else {
    if (tipo.papel) add("general", "Comprobante en papel (serie B). Ya todos son electrónicos: confirma que este sea válido.");
    if (tipo.cod === "E32" || tipo.cod === "B02") add("general", "Factura de consumo (E32): no da crédito fiscal. Lo correcto es una de crédito fiscal (E31).");
  }
  const mod = String(f.ncfMod || "").toUpperCase();
  if (mod && !tipoComprobante(mod)) add("ncfMod", "Formato inválido.");
  if (esNotaCredDeb(ncf) && !mod) add("ncfMod", "Las notas de crédito y débito necesitan el e-NCF que modifican.");

  const comp = soloDigitos(f.rncComprador);
  if (comp && cl && cl.rnc && comp !== cl.rnc)
    add("general", `Está a nombre de otro RNC (${comp}), no de ${cl.nombre || "este cliente"}: no le da crédito fiscal.`);

  if (!f.fecha) add("fecha", "Falta la fecha.");
  else if (f.periodo && f.fecha.slice(0, 7) > f.periodo) add("fecha", "Es posterior al período del reporte.");
  if (f.fechaPago && f.fecha && f.fechaPago < f.fecha) add("fechaPago", "Es anterior a la fecha de la factura.");
  if ((n(f.itbisRet) > 0 || n(f.retIsr) > 0 || f.tipoRetIsr) && !f.fechaPago) add("fechaPago", "Con retenciones, la fecha de pago es obligatoria.");

  const base = n(f.servicios) + n(f.bienes);
  if (base <= 0) add("montos", "Pon el monto en bienes, en servicios o en ambos.");
  if (base > 0 && n(f.itbis) > base * 0.185) add("itbis", "Es más del 18 % del monto.");
  if (f.itbisEstimado) add("itbisEst", "El ITBIS se calculó del total del QR. Confírmalo con la factura.");
  if (n(f.itbisProp) + n(f.itbisCosto) > n(f.itbis)) add("general", "El ITBIS al costo más el de proporcionalidad supera el ITBIS facturado.");
  if (n(f.itbisRet) > n(f.itbis)) add("general", "El ITBIS retenido supera el ITBIS facturado.");
  if (n(f.retIsr) > 0 && !f.tipoRetIsr) add("tipoRetIsr", "Elige el tipo de retención.");
  if (n(f.total) && Math.abs(n(f.total) - totalFactura(f)) > 1) add("cuadre", "Los montos no cuadran con el total de la factura.");
  if (ncf && ctx.esDuplicada && ctx.esDuplicada(f)) add("general", "Este cliente ya tiene una factura con este RNC y e-NCF.");
  return a;
}

// Sugerencias: no bloquean, se muestran con un botón para aplicarlas.
function sugerencias(f, ctx = {}) {
  const s = [], cl = ctx.cliente || null;
  const rnc = soloDigitos(f.rnc), ncf = String(f.ncf || "").toUpperCase();
  const empresa = cl && soloDigitos(cl.rnc).length === 9;
  const servicioPF = rnc.length === 11 && n(f.servicios) > 0;
  if (empresa && (servicioPF || ncf.startsWith("E41")) && !n(f.itbisRet) && !n(f.retIsr) && n(f.itbis) > 0) {
    s.push({
      id: "retPF",
      msg: ncf.startsWith("E41")
        ? "Comprobante de compras (E41): normalmente se retiene el 100 % del ITBIS y el ISR."
        : "Servicio de una persona física: normalmente se retiene el 100 % del ITBIS y el 10 % de ISR.",
      boton: "Aplicar retenciones",
      cambios: { itbisRet: n(f.itbis), retIsr: n(f.servicios) ? r2(n(f.servicios) * 0.10) : 0, tipoRetIsr: n(f.servicios) ? "02" : "", fechaPago: f.fechaPago || f.fecha || "" },
    });
  }
  return s;
}

// ---------- Columnas de la herramienta 606 (B a Z) ----------
// "cas" es el número de casilla (fila 10 de la herramienta).
const CASILLAS_DEF = [1, 2, 3, 4, 6, 8, 9, 11, 13, 23];
// Casillas que hacen falta si hay retenciones, notas de crédito u otros impuestos
const casillasNecesarias = (f) => [
  f.ncfMod && 5, f.fechaPago && 7, n(f.itbisRet) && 12, n(f.itbisCosto) && 14, n(f.itbisPerc) && 16,
  n(f.retIsr) && 17, n(f.retIsr) && 18, n(f.isrPerc) && 19, n(f.isc) && 20, n(f.otros) && 21, n(f.propina) && 22,
].filter(Boolean);
const CASILLAS_CALC = [10, 15]; // las calcula la herramienta al pulsar Validar
const dd = (iso) => { const d = yyyymmdd(iso).slice(6, 8); return d ? +d : ""; };
const COLS_DGII = [
  { col: "B", cas: 1, h: "RNC o Cédula", v: (f) => soloDigitos(f.rnc) },
  { col: "C", cas: 2, h: "Tipo Id", v: (f) => +f.tipoId || 1 },
  { col: "D", cas: 3, h: "Tipo Bienes y Servicios Comprados", v: (f) => DGII_TIPOS[f.tipoBS] || f.tipoBS },
  { col: "E", cas: 4, h: "NCF", v: (f) => String(f.ncf || "").toUpperCase() },
  { col: "F", cas: 5, h: "NCF ó Documento Modificado", v: (f) => String(f.ncfMod || "").toUpperCase() },
  { col: "G", cas: 6, h: "Fecha Comprobante", h2: "Fecha Comprobante (AAAAMM)", v: (f) => yyyymmdd(f.fecha).slice(0, 6) },
  { col: "H", cas: 6, h: "", h2: "Fecha Comprobante (DD)", v: (f) => dd(f.fecha) },
  { col: "I", cas: 7, h: "Fecha Pago", h2: "Fecha Pago (AAAAMM)", v: (f) => yyyymmdd(f.fechaPago).slice(0, 6) },
  { col: "J", cas: 7, h: "", h2: "Fecha Pago (DD)", v: (f) => dd(f.fechaPago) },
  { col: "K", cas: 8, h: "Monto Facturado en Servicios", num: true, cero: true, v: (f) => n(f.servicios) },
  { col: "L", cas: 9, h: "Monto Facturado en Bienes", num: true, cero: true, v: (f) => n(f.bienes) },
  { col: "M", cas: 10, h: "Total Monto Facturado", num: true, cero: true, v: (f) => n(f.servicios) + n(f.bienes) },
  { col: "N", cas: 11, h: "ITBIS Facturado", num: true, cero: true, v: (f) => n(f.itbis) },
  { col: "O", cas: 12, h: "ITBIS Retenido", num: true, v: (f) => n(f.itbisRet) },
  { col: "P", cas: 13, h: "ITBIS sujeto a Proporcionalidad (Art. 349)", num: true, v: (f) => n(f.itbisProp) },
  { col: "Q", cas: 14, h: "ITBIS llevado al Costo", num: true, v: (f) => n(f.itbisCosto) },
  { col: "R", cas: 15, h: "ITBIS por Adelantar", num: true, cero: true, v: (f) => itbisPorAdelantar(f) },
  { col: "S", cas: 16, h: "ITBIS percibido en compras", num: true, v: (f) => n(f.itbisPerc) },
  { col: "T", cas: 17, h: "Tipo de Retención en ISR", v: (f) => (n(f.retIsr) ? DGII_RET[f.tipoRetIsr] || f.tipoRetIsr || "" : "") },
  { col: "U", cas: 18, h: "Monto Retención Renta", num: true, v: (f) => n(f.retIsr) },
  { col: "V", cas: 19, h: "ISR Percibido en compras", num: true, v: (f) => n(f.isrPerc) },
  { col: "W", cas: 20, h: "Impuesto Selectivo al Consumo", num: true, v: (f) => n(f.isc) },
  { col: "X", cas: 21, h: "Otros Impuesto/Tasas", num: true, v: (f) => n(f.otros) },
  { col: "Y", cas: 22, h: "Monto Propina Legal", num: true, v: (f) => n(f.propina) },
  { col: "Z", cas: 23, h: "Forma de Pago", v: (f) => DGII_PAGOS[f.formaPago] || f.formaPago },
];
// act: Set de casillas que se llenan (null = todas)
function valorDGII(c, f, act) {
  if (act && !act.has(c.cas)) return "";
  const v = c.v(f);
  if (c.num) return v || c.cero ? n(v) : "";
  return v == null ? "" : v;
}
const textoCelda = (v, c) => (typeof v === "number" ? (c.num ? v.toFixed(2) : String(v)) : String(v));
// Rango que se copia del Excel y se pega en la herramienta (desde B12)
const rangoPegado = (filas) => `B12:Z${11 + Math.max(1, filas)}`;

// ---------- Excel para copiar y pegar en la herramienta ----------
// Misma distribución de la herramienta: encabezado en C4:C6 y facturas desde B12 (pintadas de amarillo).
// act: Set de casillas que se llenan. Devuelve las hojas para XLSX_MIN.crear().
const ANCHOS_DGII = [12, 13, 8, 34, 16, 16, 11, 5, 11, 5, ...COLS_DGII.slice(9).map((c) => (c.num ? 14 : 30))];
const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
// La herramienta acepta hasta 10,000 registros por envío (manual DGII).
const MAX_REGISTROS = 10000;
// El mes del 606 de una factura lo manda la FECHA del comprobante, no el mes en que se subió a la app.
// Solo si no tiene fecha se queda en el mes en que se subió.
const mesDel606 = (f) => (/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(f.fecha || "") ? f.fecha.slice(0, 7) : f.periodo);
function alinearPeriodos(lista) { let k = 0; for (const f of lista) { const m = mesDel606(f); if (m && m !== f.periodo) { f.periodo = m; k++; } } return k; }

// El 606 se envía a más tardar el día 15 del mes siguiente al período ("2026-11" -> 15 dic. 2026).
// Si cae sábado o domingo, pasa al lunes. (Los feriados no se calculan.)
function fechaLimite(per) {
  const [a, m] = String(per || "").split("-").map(Number);
  if (!a || !m) return null;
  const d = new Date(a, m, 15); // m ya es el mes siguiente (base 0)
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d;
}

function hojaDGII(cl, per, lista, nombre, act) {
  const rangoTxt = rangoPegado(lista.length);
  const filas = [
    [`Factura 606: ${cl.nombre}`], ["", "", "", "", "Formato de Envío de Compras de Bienes y Servicios"],
    [`Copia C4:C6 y pégalo en la herramienta en C4 (Pegado especial → Valores) y pulsa Inicio. Luego copia el rango amarillo ${rangoTxt} y pégalo en B12 con Pegado especial → Valores.`],
    ["RNC o Cédula", "", cl.rnc], ["Periodo", "", per.replace("-", "")], ["Cantidad Registros", "", lista.length],
    [], [], ["", "Detalle"],
    ["", ...COLS_DGII.map((c, i) => (i && COLS_DGII[i - 1].cas === c.cas ? "" : c.cas))],
    ["Líneas", ...COLS_DGII.map((c) => c.h)],
    ...lista.map((f, i) => [i + 1, ...COLS_DGII.map((c) => valorDGII(c, f, act))]),
  ];
  const tipos = ["s", ...COLS_DGII.map((c) => (c.num ? "n" : "s"))];
  return { nombre, filas, tipos, anchos: ANCHOS_DGII, negritas: [0, 3, 4, 5, 9, 10], notas: [2], congelar: 11,
    zona: { f1: 11, f2: 10 + lista.length, c1: 1, c2: 25 }, seleccion: rangoTxt };
}
// Un libro por cliente: una hoja para la herramienta por cada mes con facturas, y una de detalle con el suplidor
function hojasExcel(cl, lista, act) {
  const porMes = {};
  lista.forEach((f) => { (porMes[f.periodo] = porMes[f.periodo] || []).push(f); });
  const meses = Object.keys(porMes).sort();
  const hojas = meses.map((p) => hojaDGII(cl, p, porMes[p], meses.length === 1 ? "Pegar en DGII" : `606 ${MESES_CORTOS[+p.slice(5) - 1]} ${p.slice(0, 4)}`, act));
  if (hojas.length) hojas[0].activa = true;
  const tipos = ["s", "s", "s", ...COLS_DGII.map((c) => (c.num ? "n" : "s"))];
  const det = [["Período", "Suplidor", "Comprobante", ...COLS_DGII.map((c) => c.h2 || c.h)],
    ...lista.map((f) => { const tc = tipoComprobante(f.ncf); return [f.periodo.replace("-", ""), f.suplidor || "", tc ? tc.nombre : "", ...COLS_DGII.map((c) => valorDGII(c, f, null))]; })];
  hojas.push({ nombre: "Detalle con suplidor", filas: det, tipos, anchos: [10, 30, 18, ...ANCHOS_DGII.slice(1)] });
  return hojas;
}

// ---------- TXT (el mismo que genera la herramienta) ----------
function fila606TXT(f) {
  const num = (v) => (n(v) ? n(v).toFixed(2) : ""), req = (v) => n(v).toFixed(2);
  return [soloDigitos(f.rnc), f.tipoId, f.tipoBS, String(f.ncf || "").toUpperCase(), String(f.ncfMod || "").toUpperCase(), yyyymmdd(f.fecha), yyyymmdd(f.fechaPago),
    req(f.servicios), req(f.bienes), req(n(f.servicios) + n(f.bienes)), req(f.itbis), num(f.itbisRet), num(f.itbisProp), num(f.itbisCosto),
    req(itbisPorAdelantar(f)), num(f.itbisPerc), n(f.retIsr) ? f.tipoRetIsr : "", num(f.retIsr), num(f.isrPerc), num(f.isc), num(f.otros), num(f.propina), f.formaPago].join("|");
}

if (typeof module !== "undefined") module.exports = { n, r2, validar, sugerencias, itbisPorAdelantar, desglose, desgloseConItbis, totalFactura, tipoComprobante, COLS_DGII, valorDGII, fila606TXT, rangoPegado, casillasNecesarias, CASILLAS_DEF, hojasExcel, fechaLimite, MAX_REGISTROS, mesDel606, alinearPeriodos };
