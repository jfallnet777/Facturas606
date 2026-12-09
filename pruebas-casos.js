"use strict";
// Casos de prueba de Factura 606.
// Se corren en pruebas.html (navegador) o con:  node pruebas-correr.js
// Si cambias una regla del 606 o del lector, agrega aquí el caso que la comprueba.

const PRUEBAS = [];
const prueba = (nombre, fn) => PRUEBAS.push({ nombre, fn });
const igual = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg ? msg + ": " : ""}esperaba ${JSON.stringify(b)}, salió ${JSON.stringify(a)}`); };
const cierto = (v, msg) => { if (!v) throw new Error(msg || "esperaba verdadero"); };

const CL = { id: "c1", nombre: "Colmado Don Pedro SRL", rnc: "131558877" };
const fac = (x) => Object.assign({ id: "f1", clienteId: "c1", periodo: "2026-11", rnc: "101001234", tipoId: "1", tipoBS: "02", ncf: "E310000045210", ncfMod: "",
  fecha: "2026-11-02", fechaPago: "", total: 0, servicios: 0, bienes: 1000, itbis: 180, itbisRet: 0, itbisProp: 0, itbisCosto: 0, itbisPerc: 0,
  tipoRetIsr: "", retIsr: 0, isrPerc: 0, isc: 0, otros: 0, propina: 0, formaPago: "02", rncComprador: "", itbisEstimado: false }, x);
const campos = (f, cl = CL) => validar(f, { cliente: cl }).map((a) => a.campo);

// ---------- Cálculos del 606 ----------
prueba("ITBIS por adelantar NO resta el ITBIS retenido", () => igual(itbisPorAdelantar(fac({ itbis: 2700, itbisRet: 2700 })), 2700));
prueba("ITBIS por adelantar = facturado − llevado al costo (instructivo DGII)", () => igual(itbisPorAdelantar(fac({ itbis: 1000, itbisCosto: 200 })), 800));
prueba("ITBIS por adelantar NO resta el sujeto a proporcionalidad", () => igual(itbisPorAdelantar(fac({ itbis: 1000, itbisProp: 100 })), 1000));
prueba("Desglose con ITBIS 18 % incluido", () => igual(desglose(1180, "18", "bienes"), { bienes: 1000, servicios: 0, itbis: 180, propina: 0 }));
prueba("Desglose con 18 % + 10 % de ley", () => igual(desglose(1280, "18p", "servicios"), { bienes: 0, servicios: 1000, itbis: 180, propina: 100 }));
prueba("Desglose con el ITBIS escrito (factura con exentos)", () => igual(desgloseConItbis(1312, 162, 0, "bienes"), { bienes: 1150, servicios: 0, itbis: 162, propina: 0 }));

// ---------- Validaciones ----------
prueba("Una e-CF correcta no tiene avisos", () => igual(campos(fac()), []));
prueba("e-NCF con letra O en vez de cero no es válido", () => cierto(campos(fac({ ncf: "E31OOO0001234" })).includes("ncf")));
prueba("e-NCF de tipo inexistente (E42) no es válido", () => cierto(campos(fac({ ncf: "E420000000001" })).includes("ncf")));
prueba("Serie B (papel) se marca para revisar", () => cierto(campos(fac({ ncf: "B0100000123" })).includes("general")));
prueba("Factura de consumo (E32) se marca", () => cierto(validar(fac({ ncf: "E320000000123" }), { cliente: CL }).some((a) => /consumo/i.test(a.msg))));
prueba("Nota de crédito (E34) pide el e-NCF que modifica", () => cierto(campos(fac({ ncf: "E340000000001" })).includes("ncfMod")));
prueba("Factura a nombre de otro RNC se marca", () => cierto(validar(fac({ rncComprador: "130000001" }), { cliente: CL }).some((a) => /otro RNC/.test(a.msg))));
prueba("Factura a nombre del cliente no se marca", () => igual(campos(fac({ rncComprador: "131558877" })), []));
prueba("ITBIS calculado del QR pide confirmación", () => cierto(campos(fac({ itbisEstimado: true })).includes("itbisEst")));
prueba("Con retenciones, falta la fecha de pago", () => cierto(campos(fac({ itbisRet: 180 })).includes("fechaPago")));
prueba("ITBIS retenido mayor que el facturado", () => cierto(validar(fac({ itbisRet: 500, fechaPago: "2026-11-20" }), { cliente: CL }).some((a) => /retenido supera/.test(a.msg))));
prueba("Duplicada (mismo RNC y e-NCF)", () => cierto(validar(fac(), { cliente: CL, esDuplicada: () => true }).some((a) => /ya tiene/.test(a.msg))));
prueba("Pago al exterior (E47) lleva el RNC del cliente y no se marca", () => igual(campos(fac({ ncf: "E470000000001", rnc: "131558877" })), []));
prueba("Pago al exterior (E47) con otro RNC se marca", () => cierto(campos(fac({ ncf: "E470000000001" })).includes("rnc")));
prueba("Pago al exterior (E47) con propina o ITBIS retenido se marca (manual DGII)", () => cierto(validar(fac({ ncf: "E470000000001", rnc: "131558877", propina: 10 }), { cliente: CL }).some((a) => /no se llenan: propina/.test(a.msg))));
prueba("Tipo de retención ISR sin fecha de pago se marca", () => cierto(campos(fac({ tipoRetIsr: "02" })).includes("fechaPago")));
prueba("Fecha límite: día 15 del mes siguiente", () => igual(fechaLimite("2026-11").toDateString(), new Date(2026, 11, 15).toDateString()));
prueba("Fecha límite: si el 15 cae domingo pasa al lunes", () => igual(fechaLimite("2026-10").toDateString(), new Date(2026, 10, 16).toDateString()));
prueba("Forma de pago Permuta con el texto exacto de la herramienta", () => igual(DGII_PAGOS["05"], "05 -  PERMUTA"));
prueba("ITBIS mayor que el 18 %", () => cierto(campos(fac({ itbis: 300 })).includes("itbis")));

// ---------- Sugerencias ----------
const pf = fac({ rnc: "00112345678", tipoId: "2", servicios: 15000, bienes: 0, itbis: 2700 });
prueba("Sugiere retener a una persona física que da servicios", () => {
  const s = sugerencias(pf, { cliente: CL });
  igual(s.length, 1); igual(s[0].cambios.itbisRet, 2700); igual(s[0].cambios.retIsr, 1500); igual(s[0].cambios.tipoRetIsr, "02");
});
prueba("No sugiere retener si el cliente es persona física", () => igual(sugerencias(pf, { cliente: { ...CL, rnc: "00114567890" } }).length, 0));
prueba("No sugiere retener si ya tiene retenciones", () => igual(sugerencias({ ...pf, itbisRet: 2700 }, { cliente: CL }).length, 0));

// ---------- Exportación ----------
prueba("TXT: 23 campos y la casilla 15 sin restar el retenido", () => {
  const c = fila606TXT(fac({ servicios: 15000, bienes: 0, itbis: 2700, itbisRet: 2700, retIsr: 1500, tipoRetIsr: "02", fechaPago: "2026-11-20" })).split("|");
  igual(c.length, 23); igual(c[11], "2700.00", "ITBIS retenido"); igual(c[14], "2700.00", "ITBIS por adelantar"); igual(c[16], "02", "tipo de retención");
});
prueba("Rango para pegar en la herramienta", () => { igual(rangoPegado(5), "B12:Z16"); igual(rangoPegado(1), "B12:Z12"); });
prueba("Excel: cantidad en C6, rango seleccionado y zona amarilla", () => {
  const h = hojasExcel(CL, [fac(), fac({ id: "f2", ncf: "E310000045211" })], new Set(CASILLAS_DEF));
  igual(h.length, 2, "hojas"); igual(h[0].filas[3][2], "131558877", "C4"); igual(h[0].filas[4][2], "202611", "C5"); igual(h[0].filas[5][2], 2, "C6");
  igual(h[0].seleccion, "B12:Z13"); igual(h[0].zona, { f1: 11, f2: 12, c1: 1, c2: 25 });
  igual(h[0].filas[11][1], "101001234", "B12"); igual(h[0].filas[11][4], "E310000045210", "E12");
});
prueba("Excel de varios meses: una hoja por mes", () => {
  const h = hojasExcel(CL, [fac(), fac({ id: "f2", periodo: "2026-12", fecha: "2026-12-03", ncf: "E310000045299" })], new Set(CASILLAS_DEF));
  igual(h.map((x) => x.nombre), ["606 Nov 2026", "606 Dic 2026", "Detalle con suplidor"]);
});
prueba("Avisa qué casillas faltan cuando hay retenciones", () => igual(casillasNecesarias(fac({ fechaPago: "2026-11-20", itbisRet: 10, retIsr: 5 })), [7, 12, 17, 18]));

// ---------- Mes de cada factura ----------
prueba("El mes del 606 lo manda la fecha de la factura, no el mes en que se subió", () => igual(mesDel606(fac({ periodo: "2026-11", fecha: "2026-09-14" })), "2026-09"));
prueba("Sin fecha, la factura se queda en el mes en que se subió", () => igual(mesDel606(fac({ periodo: "2026-11", fecha: "" })), "2026-11"));
prueba("Una factura de septiembre subida en noviembre no sale en el Excel de noviembre", () => {
  const l = [fac({ id: "a", periodo: "2026-11", fecha: "2026-09-14" }), fac({ id: "b", periodo: "2026-11", fecha: "2026-11-03" })];
  igual(alinearPeriodos(l), 1);
  igual(l.filter((f) => f.periodo === "2026-11").map((f) => f.id), ["b"]);
  igual(hojasExcel(CL, l, null).map((h) => h.nombre), ["606 Sep 2026", "606 Nov 2026", "Detalle con suplidor"]);
});

// ---------- Lector ----------
const ECF_IMPRESO = `DISTRIBUIDORA CORRIPIO SAS
RNC: 101001234
Av. Nunez de Caceres 12, Santo Domingo  Tel. 809-555-1234
FACTURA DE CREDITO FISCAL ELECTRONICA
e-NCF: E310000045210
Fecha de emision: 02-11-2026
Fecha de vencimiento de la secuencia: 31-12-2027
RNC Comprador: 131558877
Descripcion          Cant   Precio    Valor
ARROZ 10 LB             2   450.00   900.00
HUEVOS (EXENTO)         1   250.00   250.00
Subtotal Gravado                     900.00
Subtotal Exento                      250.00
Total ITBIS                          162.00
Monto Total                        1,312.00`;
prueba("Lee una e-CF impresa: RNC, e-NCF, fecha, subtotales, ITBIS y total", () => {
  const d = extraerDeTexto(ECF_IMPRESO, "131558877");
  igual([d.rnc, d.ncf, d.fecha, d.subtotal, d.itbis, d.total, d.itbisLeido], ["101001234", "E310000045210", "2026-11-02", 1150, 162, 1312, true]);
  igual(d.rncComprador, "", "a nombre del cliente");
});
prueba("Detecta que la factura está a nombre de otro RNC", () => {
  igual(extraerDeTexto(ECF_IMPRESO.replace("RNC Comprador: 131558877", "RNC Comprador: 130000001"), "131558877").rncComprador, "130000001");
});
const URL_QR = "https://ecf.dgii.gov.do/ecf/ConsultaTimbre?RncEmisor=101001234&RncComprador=131558877&ENCF=E310000045210&FechaEmision=02-11-2026&MontoTotal=1312.00&FechaFirma=02-11-2026%2010:00:00&CodigoSeguridad=abc123";
prueba("QR de una e-CF de crédito fiscal", () => {
  const q = interpretarQR(URL_QR);
  igual([q.rnc, q.rncComprador, q.ncf, q.fecha, q.total], ["101001234", "131558877", "E310000045210", "2026-11-02", 1312]);
});
prueba("QR de consumo (no trae fecha)", () => {
  const q = interpretarQR("https://fc.dgii.gov.do/ecf/ConsultaTimbreFC?RncEmisor=101001234&ENCF=E320000000123&MontoTotal=1500.00&CodigoSeguridad=xyz");
  igual([q.ncf, q.fecha, q.total], ["E320000000123", "", 1500]);
});
prueba("QR con &amp; (copiado de una página) se lee igual", () => igual(interpretarQR(URL_QR.replace(/&/g, "&amp;")).ncf, "E310000045210"));
prueba("Un QR que no es de factura no se acepta", () => { igual(interpretarQR("https://wa.me/18095551234"), null); igual(interpretarQR("Hola"), null); igual(interpretarQR("https://ecf.dgii.gov.do/x?RncEmisor=12345&ENCF=E310000045210"), null); });
prueba("Suplidor: nombre de la primera línea de la e-CF", () => igual(extraerDeTexto(ECF_IMPRESO, "131558877").suplidor, "DISTRIBUIDORA CORRIPIO SAS"));
prueba("Suplidor: no toma el título ni la dirección", () => {
  const t = `FACTURA DE CREDITO FISCAL ELECTRONICA\nC/ Duarte #45, Santiago\nFERRETERIA EL MARTILLO SRL\nRNC: 130456789\ne-NCF: E310000000077\nCliente: Colmado Don Pedro SRL`;
  igual(extraerDeTexto(t, "131558877").suplidor, "FERRETERIA EL MARTILLO SRL");
});
prueba("Suplidor: usa la etiqueta Razón social del emisor", () => {
  const t = `Logo\nRazón Social Emisor: Papelería La Moderna, SRL\nRNC Emisor: 131234567\nRazón Social Comprador: Colmado Don Pedro SRL`;
  igual(extraerDeTexto(t, "131558877").suplidor, "Papelería La Moderna, SRL");
});
prueba("Suplidor: no confunde el nombre del cliente", () => {
  const t = `e-NCF E310000000099\nCLIENTE: COLMADO DON PEDRO SRL\nRNC 131558877`;
  igual(extraerDeTexto(t, "131558877").suplidor, "");
});
prueba("QR + texto: usa el ITBIS impreso si el total cuadra", () => {
  const c = combinarQRyTexto(interpretarQR(URL_QR), extraerDeTexto(ECF_IMPRESO, "131558877"));
  igual([c.itbisEstimado, c.itbis, c.subtotal], [false, 162, 1150]);
});
prueba("QR + texto: si el total no cuadra, el ITBIS queda estimado", () => {
  const c = combinarQRyTexto(interpretarQR(URL_QR.replace("MontoTotal=1312.00", "MontoTotal=2000.00")), extraerDeTexto(ECF_IMPRESO, "131558877"));
  igual(c.itbisEstimado, true);
});
prueba("QR + texto: un ITBIS imposible (más del 18 %) queda estimado", () => {
  const c = combinarQRyTexto(interpretarQR(URL_QR), extraerDeTexto(ECF_IMPRESO.replace("162.00", "999.00"), "131558877"));
  igual(c.itbisEstimado, true);
});
prueba("QR sin texto: ITBIS estimado", () => igual(combinarQRyTexto(interpretarQR(URL_QR), null).itbisEstimado, true));
prueba("Montos con coma decimal", () => { igual(aNum("1.234,50"), 1234.5); igual(aNum("1,234.50"), 1234.5); });
prueba("Corrige O por 0 en un e-NCF leído por OCR", () => igual(buscarNCFs("e-NCF: E31OOOOO45210").map((x) => x.ncf), ["E310000045210"]));

// ---------- Ejecutar ----------
function correrPruebas() {
  return PRUEBAS.map((p) => { try { p.fn(); return { nombre: p.nombre, ok: true }; } catch (e) { return { nombre: p.nombre, ok: false, error: e.message }; } });
}
