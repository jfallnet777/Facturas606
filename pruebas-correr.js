// Corre las pruebas sin navegador:  node pruebas-correr.js
// Con una ruta, también guarda un Excel de ejemplo:  node pruebas-correr.js ejemplo.xlsx
const fs = require("fs"), path = require("path"), vm = require("vm");
const raiz = __dirname;
const ctx = vm.createContext({ console, TextEncoder, Blob, URL, document: { baseURI: "http://localhost/" } });
for (const a of ["catalogos.js", "reglas606.js", "lector.js", "xlsx.js", "pruebas-casos.js"])
  vm.runInContext(fs.readFileSync(path.join(raiz, a), "utf8"), ctx, { filename: a });

const res = vm.runInContext("correrPruebas()", ctx);
for (const r of res) console.log(`${r.ok ? "✓" : "✗"} ${r.nombre}${r.ok ? "" : "\n    " + r.error}`);
const mal = res.filter((r) => !r.ok).length;
console.log(`\n${res.length - mal} de ${res.length} pruebas bien.`);

if (process.argv[2]) {
  vm.runInContext(`var _xl = hojasExcel(CL, [fac(), fac({ id: "f2", ncf: "E310000045211", servicios: 15000, bienes: 0, itbis: 2700, itbisRet: 2700, rnc: "00112345678", tipoId: "2", retIsr: 1500, tipoRetIsr: "02", fechaPago: "2026-11-20" })], new Set(CASILLAS_DEF)); var _blob = XLSX_MIN.crear(_xl);`, ctx);
  ctx._blob.arrayBuffer().then((b) => { fs.writeFileSync(process.argv[2], Buffer.from(b)); console.log("Excel de ejemplo:", process.argv[2]); });
}
process.exitCode = mal ? 1 : 0;
