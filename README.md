# Factura 606 · v12

Una PWA para contadores con varios clientes de iguala. Lee las facturas electrónicas (e-CF) **sin IA y sin servidores**, avisa de lo que hay que revisar y arma el **Excel para copiar y pegar en la herramienta Formato 606 de la DGII**.

## Cómo se usa
1. **Clientes:** cada cliente es una carpeta con su RNC.
2. **Escanear:**
   - **QR en ráfaga** con la cámara: una e-CF tras otra. El QR trae el total pero no el ITBIS, así que en el panel se compara el ITBIS con la factura que se tiene en la mano (o se escribe si trae productos exentos).
   - **PDF o fotos** en lote: del PDF del e-CF sale el ITBIS exacto. En las fotos, la app lee el QR y además el texto (OCR) para sacar el ITBIS. Si el total del texto no cuadra con el del QR, el ITBIS queda como *estimado* y se marca para confirmar.
   - **A mano**, con “Guardar y otra”.
3. **Revisar:** solo lo que la app marca. Por ejemplo: un e-NCF inválido, una factura de consumo (E32), una factura a nombre de otro RNC, una duplicada, retenciones sin fecha de pago o un ITBIS estimado. A los servicios de personas físicas les sugiere las retenciones (100 % del ITBIS y 10 % de ISR).
4. **Exportar → Descargar Excel.** En el Excel:
   - Copia `C4:C6` (RNC, período y cantidad) y pégalo en la herramienta en `C4` con **Pegado especial → Valores**. Pulsa **Inicio**.
   - Copia el **rango amarillo** (`B12:Z…`, ya viene seleccionado) y pégalo en la herramienta en `B12` con **Pegado especial → Valores**.
   - En la herramienta pulsa **Validar** y genera el archivo.

## Publicar en GitHub Pages
1. Sube **todos** los archivos a la raíz del repositorio. Van sueltos, sin carpetas: así se pueden arrastrar de una vez en **Add file → Upload files**.
2. Ve a **Settings → Pages → Deploy from a branch**, rama `main`, carpeta `/ (root)`.
3. En el celular, abre el enlace e **instala la app** (Agregar a pantalla de inicio). Instalada, el navegador protege los datos y no los borra.
4. En **Ajustes → Preparar para usar sin internet**, se descargan de una vez los lectores (unos 12 MB).

## Datos
- Se guardan en el navegador del equipo (IndexedDB), sin el límite de 5 MB de la versión anterior. Al abrir la v7, los datos de la v6 pasan solos.
- **Ajustes → Pasar los datos a otro equipo:** envía un archivo por WhatsApp o por correo. En el otro equipo se abre con **Recibir datos**: agrega lo nuevo, actualiza lo que se cambió después y quita lo que se borró.
- La app avisa en Inicio cuando pasan 7 días sin un respaldo.

## Para quien mantenga el código
| Archivo | Qué hace |
|---|---|
| `reglas606.js` | Reglas fiscales: validaciones, ITBIS por adelantar, sugerencias, columnas de la herramienta y armado del Excel. No toca la pantalla. |
| `lector.js` | Lectura: QR, pdf.js, OCR con Tesseract y reglas para sacar los datos del texto (`extraerDeTexto`). |
| `catalogos.js` | Catálogos de la DGII (tipos de gasto, formas de pago, retenciones, tipos de e-CF). |
| `xlsx.js` | Generador mínimo de `.xlsx`, sin librerías. |
| `app.js` | Pantalla, almacenamiento, respaldo y sincronización. |
| `jsQR.js`, `tesseract*.js`, `spa.traineddata.gz`, `pdf*.js` | Librerías para leer sin internet: jsQR, Tesseract.js (con el idioma español) y pdf.js. Sus licencias están en `LICENSE-*.txt`. |
| `pruebas.html`, `pruebas-casos.js`, `pruebas-correr.js` | 44 casos. Ábrelos en el navegador (`pruebas.html`) o córrelos con `node pruebas-correr.js`. |

- Si la DGII cambia las columnas, ajusta `COLS_DGII` en `reglas606.js` y corre las pruebas.
- Cuando publiques cambios, sube la versión en `app.js` (`VERSION_APP`), en `sw.js` (`VERSION`) y en `index.html` (`data-version` y los `?v=`). Las tres deben ser iguales.
- Casilla 15 (ITBIS por adelantar) = ITBIS facturado − ITBIS llevado al costo, según el instructivo de la DGII (julio 2025). No se restan ni el ITBIS retenido ni el sujeto a proporcionalidad. La herramienta la calcula sola al pulsar **Validar**.
- En pagos al exterior (E47) la casilla 1 lleva el RNC del propio cliente, y no se llenan ITBIS retenido, proporcionalidad, ITBIS al costo, ISR percibido, selectivo, otros impuestos ni propina (manual de llenado de la DGII, feb. 2026).
- Fecha límite: día 15 del mes siguiente; si cae sábado o domingo, la app la pasa al lunes (los feriados no se calculan). Máximo 10,000 facturas por envío. Si un cliente no tuvo compras, el 606 se envía en cero en la Oficina Virtual (Declaraciones en cero).
- Revisado contra la herramienta oficial “Formato de Envío 606 (NG 07-2018 y 05-2019), Versión 2025”: encabezado en C4:C6, facturas desde B12 (B a Z) y textos de las listas iguales a los de la herramienta. Hay que pulsar **Inicio** antes de pegar las facturas, porque la hoja está protegida hasta entonces.

## Diseño y movimiento (v8)
- Letras: **Bricolage Grotesque** (títulos y cifras), **Plus Jakarta Sans** (texto) y **JetBrains Mono** (RNC y e-NCF), de Google Fonts. El service worker las guarda para usarlas sin internet.
- Colores y sombras en variables al inicio de `styles.css`. Las animaciones están al final, en la sección **Movimiento**; las que necesitan JavaScript están en `app.js`, sección **Movimiento** (`animarEntrada`, `contarCifras`, `moverIndicador`, `celebrar`).
- Si el celular tiene activado "reducir movimiento", la app no anima nada.
## Contraseña, temas e icono (v9)
- **Contraseña:** al entrar a la app se ofrece crearla (una vez; después está en **Ajustes → Seguridad**). Se pide al abrir y al volver tras el tiempo elegido (1, 5, 15 min o 1 hora). Tras 5 intentos fallidos hay que esperar, cada vez más. Solo se guarda una huella (PBKDF2 con sal), nunca la contraseña. Tapa la app, pero no cifra los datos del navegador. El respaldo no lleva la contraseña.
- **Si se olvida:** "Olvidé mi contraseña" borra los datos de ese equipo (con doble confirmación). Después se restaura un respaldo.
- **Temas:** Auto, Claro, Oscuro, Arena, Menta, Lavanda, Océano y Vino. Los colores están en `styles.css` (sección Temas) y la lista en `TEMAS` (`app.js`).
- **Icono:** `icon-512.png`, `icon-192.png`, `apple-touch-icon.png` (iPhone) y `favicon-32.png`. Sirve también como icono adaptable de Android.
- La página no se recarga al estirar hacia abajo (`overscroll-behavior`).
## Lector QR, suplidores, quitar clientes y colores (v10)
- **Lector QR nuevo:** usa ZXing (`zxing-reader.js` + `zxing_reader.wasm`, licencia MIT en `LICENSE-zxing-wasm.txt`), el mismo motor de las apps de escáner. En Android usa primero el lector del celular; jsQR queda de respaldo.
  - En fotos y PDF busca el QR en toda la imagen y por partes (lo agranda si es chico). Si hay varios QR, elige el de la factura electrónica.
  - En la ráfaga la cámara queda abierta entre facturas. Lee el centro de la imagen a buena resolución, ignora los QR que no son de e-CF y no vuelve a abrir la factura que acabas de guardar. Hay botón de linterna y de acercar si el celular los tiene, y un pitido y destello al leer.
- **Suplidor:** el QR de la DGII no trae el nombre, solo el RNC. El nombre sale de la lista de suplidores; si el RNC es nuevo, la ráfaga lo marca y pide escribirlo una vez. En PDF y fotos, el lector de texto busca "Razón social", nombres con SRL/SAS/SA o la línea encima del RNC, y descarta títulos, direcciones y el bloque del cliente.
- **Suplidores** (Ajustes): añadir, corregir (corrige también sus facturas), quitar con deshacer, y **Pegar lista** con dos columnas copiadas de Excel (RNC y nombre).
- **Quitar clientes:** en Clientes (abajo) o Ajustes. Se marcan uno o varios, se ve cuántas facturas se pierden, hay que escribir BORRAR si tienen facturas, y se puede deshacer unos segundos.
- **12 colores de carpeta:** se agregaron Turquesa, Lima, Rojo y Canela. Los 8 de antes no cambian.
## Colores, temas y Excel de un solo mes (v11)
- **Colores de las carpetas:** en Clientes (abajo) → **Colores**, o Ajustes → Colores de las carpetas. Se cambia el color de cada cliente con un toque. El último cuadro abre el selector del teléfono o la PC para elegir **cualquier color**; el texto de la carpeta se pone blanco u oscuro solo. También está en la ficha del cliente. Se guarda como `color: "propio"` y `colorPropio: "#rrggbb"`.
- **Temas:** se agregaron Cielo (claro), Grafito y Bosque (oscuros). Son 11 en total con Auto.
- **Período del Excel:** en Exportar → Período hay **Un solo mes** (por defecto) o **Varios meses**. Con un solo mes, el Excel de cada cliente (y "Descargar los N Excel") lleva solo las facturas del mes elegido. Con varios meses sale una hoja por mes.
## El mes de cada factura sale de su fecha (v12)
- Cada factura va al 606 del **mes de su fecha de comprobante**, no del mes en que se subió a la app. Si no tiene fecha, queda en el mes en que se subió.
- Al abrir la v12, las facturas ya guardadas se pasan solas al mes de su fecha.
- Al guardar una factura de otro mes, la app avisa: "Guardada en septiembre 2026 (por su fecha)". La regla es `mesDel606` / `alinearPeriodos` en `reglas606.js`, y se aplica en cada guardado.
- Tema nuevo: **Durazno** (claro). Son 12 con Auto.