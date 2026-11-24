# alita

La asistente de Ivanna y Sergio para lo de todos los días: el negocio que vende maní por porciones
y también lo de la casa.

- **Ventas** — cada quien vende lo que le entregaron, no la bodega entera: arma la venta tocando productos, ajusta cantidades y al registrarla el inventario se descuenta solo. Abajo queda el historial de los dos últimos días que tuvieron ventas, cada uno con su total, sus porciones y cuánto quedó fiado.
- **Calculadora** — con lo que costó la mercadería y el precio al que quieres vender, dice **cuánto poner en cada bolsa** para terminar con el doble de lo pagado, cuántas salen y cuántas hay que vender para recuperar lo invertido. El tamaño se puede escribir a mano para tantear otras bolsas, y vuelve al calculado en cuanto cambia algún dato de la compra. No toca la base: es solo aritmética.
- **Fiados** — anotar un cliente en la venta significa que se la lleva y paga después. Esta pantalla junta lo pendiente por persona, con cuánto debe, desde cuándo y el detalle de lo que se llevó, y permite cobrar una venta o todas de una vez. "Copiar" deja el detalle de la deuda escrito para pegarlo en WhatsApp y cobrar.
- **Inventario** — la bodega: crea el producto (nombre, porción en gramos o unidades, precio), súmale porciones cuando llega una tanda, ajusta el conteo cuando algo no cuadra —el de la bodega o el de lo que lleva cada persona—, y **entrega** porciones a quien va a venderlas o recibe de vuelta lo que sobró.
- **Peso** — cada quien anota su peso en kilos, una vez al día. Si se pasó un día, se elige la fecha y el pesaje queda guardado con ella, no con la de hoy; como no se sabe a qué hora fue, el historial no le inventa una. Solo se toca el propio, y un día que ya tiene peso se corrige en vez de duplicarse. Abajo el historial va por día —una tarjeta por fecha, del más reciente al más antiguo— con lo que pesó cada quien y cuánto subió o bajó respecto de su vez anterior.
- **Gastos** — los gastos de la casa. Se anota en qué se gastó, cuánto, en qué categoría y en cuántas cuotas; la fecha y la hora las pone la app. Lo escrito se puede corregir después desde **Editar**, en la misma fila; el monto, las cuotas y quién pagó no, porque mueven los totales: para eso se borra y se anota de nuevo. Todo se organiza por **período del 25 al 25** —el de febrero va del 25 de enero al 25 de febrero—, así que cada cuota cae sola en el período que le toca. Aparte se administran los **gastos fijos** —el agua, la luz, el dividendo: el nombre se escribe a mano—, con quién los paga y hasta qué mes van, o indefinidos. Los hay de dos clases: los de monto parejo, que valen lo mismo en todos los períodos, y los que **cambian cada mes**, que aparecen en cada período esperando su monto y se anotan cuando llega la cuenta. Cualquiera se puede editar, terminar en un mes o borrar. Las **categorías** de un gasto también se administran desde acá: se crean, se renombran, se archivan cuando dejan de usarse y se borran si no las usa ningún gasto. Cada persona tiene **su color** —el mismo que en Peso—, así que de un vistazo se ve qué paga Ivanna y qué paga Sergio; las píldoras de color son nombres, y las de contorno son datos del gasto. Cada gasto, suelto, en cuotas o fijo, es de quien se eligió como pagador al anotarlo, que parte siendo uno mismo. Arriba, el resumen del período dice **cuánto puso cada uno**, cuánto hay que pasarle al otro para quedar iguales —el mes se reparte a medias— y el total gastado.
- **Auto** — los vehículos de la casa y todo lo que se gasta en ellos. Se registra cada uno con marca, modelo, año, patente y, si se quiere, color, VIN y notas, y cada cuántos km le toca mantención (10.000 si no se dice otra cosa). A cada vehículo se le anotan **mantenciones** y **reparaciones** —fecha, kilometraje, taller, observaciones y fotos— y **compras u otros gastos** con su categoría, proveedor y comprobante. Lo que se hizo o se compró se ingresa **línea por línea, como en Gastos**: cada línea dice qué fue y cuánto costó, y en el taller además si fue mano de obra, un repuesto o un insumo. El total es siempre la suma de las líneas, y en el detalle se ve cuánto fue de cada clase. La próxima mantención se cuenta desde el kilometraje en que **de verdad** se hizo la última: la de los 70.000 hecha a los 73.000 deja la siguiente a los 83.000, con la pauta de los 80.000. Un auto con años encima no parte de cero: basta con anotar su última mantención. La app no sigue el cuentakilómetros ni avisa nada; el kilometraje que muestra es el último anotado. El panel dice por vehículo su última y su próxima mantención y lo invertido; adentro está el historial por año, filtrable por tipo, y cuánto se gastó entre dos fechas. No se mezcla con Gastos: lo del auto vive solo acá.

Precios en pesos chilenos, sin decimales.

## Stack

| Pieza | Qué usa |
| --- | --- |
| Interfaz | Vue 3 + Vite + TypeScript |
| Estilos | Tailwind CSS v4 (`@theme` con la paleta tostada) |
| Datos | Convex (esquema, mutaciones y consultas en vivo) |
| Hosting | Vercel |

## Poner a andar el proyecto

```bash
npm install
npx convex dev   # conecta el deployment y crea .env.local con VITE_CONVEX_URL
npm run dev      # en otra terminal
```

`npx convex dev` queda corriendo y publica los cambios de `convex/` al instante. Mientras no exista
`VITE_CONVEX_URL`, la app muestra en pantalla las instrucciones de conexión en vez de fallar.

## Estructura

```
convex/
  schema.ts     tablas products, stockMoves, sales, weights y gastos
  products.ts   crear, editar, sumar stock, ajustar conteo, archivar
  auth.ts       entrar, salir, sesiones y los guardias requireUser/requireAdmin
  users.ts      crear cuentas, cambiar contraseñas, nombrar administradores
  holdings.ts   lo que lleva cada persona: entregar, devolver, consultar
  sales.ts      registrar venta (descuenta lo que lleva), historial por día, cobrar
                fiados, deudas por persona, anular
  customers.ts  nombres a los que ya has fiado, para autocompletar
  weights.ts    el peso de cada quien: uno por día, propio, con su historial
  expenses.ts   gastos del hogar por período del 25 al 25, cuotas, gastos fijos
                y las categorías que se administran desde la app
  auto.ts       tipos y categorías de los movimientos de un vehículo, y cómo se
                calcula la próxima mantención; lo comparten servidor y pantalla
  vehicles.ts   vehículos y su bitácora: mantenciones, reparaciones, compras,
                gastos y sus fotos en el almacenamiento de archivos de Convex
src/
  lib/convex.ts composables useQuery / useMutation sobre ConvexClient
  lib/format.ts moneda CLP, horas, rango del día, etiquetas de porción y de período
  lib/personas.ts el color de cada persona, igual en todas las pantallas
  lib/archivos.ts achica las fotos y sube fotos y PDF a Convex
  components/   LoginScreen, SalesScreen, InventoryScreen, DebtsScreen,
                CalculatorScreen, WeightScreen, FinanceScreen, AutoScreen, AdminScreen,
                DeliveryPanel, CountPanel, CustomerField, ExpenseForm, FixedExpenseForm,
                CategoryManager, ProductForm, ProductRow, ProductMoves, StockGauge,
                VehicleForm, VehicleDetail, VehicleEventForm
```

## Cómo se cuenta el stock

El producto define su porción —250 g, 1 unidad— y todo se cuenta en **porciones listas para vender**.

Una porción también puede llevar **varias cosas dentro**: al crear el producto se elige *Mezcla* y se
anota cada elemento con su medida, por ejemplo almendra 40 g y maní 35 g. Eso sigue siendo **un solo
producto**: una bolsa, un precio, una porción. Se entrega, se vende y se cuenta igual que cualquier
otro, y donde antes decía "250 g" ahora dice "almendra 40 g + maní 35 g". Los elementos son la receta
de la bolsa, no productos aparte: no tienen stock propio ni se descuentan por separado.

El stock vive en dos lugares. `products.stock` es la **bodega**: lo que hay guardado sin repartir.
La tabla `holdings` es lo que **lleva cada persona**, y de ahí sale el descuento al vender: quien no
tiene una porción encima no puede venderla, por mucho que la bodega esté llena.

La bodega baja solo cuando se entrega, y sube cuando entra una tanda o alguien devuelve lo que no
vendió. Esos movimientos quedan en `stockMoves` con el stock resultante y con a quién se entregó, y
se leen desde el botón **Ver movimientos** de cada producto: ahí está su historia completa, desde el
stock inicial hasta la última entrega.

**Ajustar conteo** corrige un número que no cuadra, y se elige qué se contó: la bodega, o lo que
lleva una persona. Contar lo de una persona cambia solo su carga —la bodega se queda como está— y
queda en `stockMoves` como `ajusteCarga`, con quién y con cuánto quedó.
Anular una venta devuelve las porciones a quien vendió, que es de donde salieron.

## Versiones

La versión está en `package.json` y se ve al pie del login. Vite la escribe en la app al armarla
(`__APP_VERSION__`, en `vite.config.ts`), así que lo que se ve es siempre lo que está desplegado.

Se sube junto con el cambio que la justifica, en el mismo commit, y ese commit se marca con su
etiqueta `vX.Y.Z`:

- **parche** (`1.0.0 → 1.0.1`): un arreglo, o un ajuste de cómo se ve algo.
- **menor** (`1.0.0 → 1.1.0`): algo nuevo que se puede hacer.
- **mayor** (`1.0.0 → 2.0.0`): un cambio que obliga a hacer las cosas de otra manera.

```bash
npm version minor --no-git-tag-version   # o patch, o major
```

## Desplegar en Vercel

```bash
npx convex deploy   # publica las funciones al deployment de producción
vercel              # o conecta el repo de GitHub desde el panel de Vercel
```

En el proyecto de Vercel hay que definir `VITE_CONVEX_URL` con la URL del deployment de producción de
Convex.

## Entrar

La app pide usuario y contraseña. Las contraseñas no se guardan: de cada una se almacena su
derivación PBKDF2-SHA256 con 120.000 iteraciones y una sal distinta por usuario. Entrar devuelve un
token de sesión que dura un mes, se guarda en el navegador y viaja en **cada** consulta y mutación;
`requireUser` lo valida antes de tocar la base, así que sin sesión no se lee ni se escribe nada.

Los usuarios se crean con una función que se corre a mano, una vez por deployment. La contraseña va
como argumento y no está escrita en ningún archivo del repositorio:

```bash
npx convex run auth:seed '{"password":"…"}'          # desarrollo
npx convex run auth:seed '{"password":"…"}' --prod   # producción
```

Crea `sergio` e `ivanna` si no existen, ambos con esa contraseña, y deja intactos los que ya estén.

## Administrar usuarios

Quien administra ve una pestaña **Usuarios** donde crea cuentas, cambia contraseñas, nombra o quita
administradores y elimina cuentas. Cambiar una contraseña cierra las sesiones que esa cuenta tuviera
abiertas en otros equipos, menos la de quien hizo el cambio. Cualquiera puede cambiar la suya; solo
quien administra puede cambiar la de otro.

Dos reglas impiden dejar el sistema sin dueño: nadie puede quitarse a sí mismo la administración ni
borrar su propia cuenta, y siempre tiene que quedar al menos un administrador.

Los primeros administradores se nombran una vez por deployment, con una función que se cierra sola en
cuanto existe alguno:

```bash
npx convex run users:bootstrapAdmins '{"usernames":["sergio","ivanna"]}'
npx convex run users:bootstrapAdmins '{"usernames":["sergio","ivanna"]}' --prod
```

`auth:seed`, `users:bootstrapAdmins` y `customers:backfill` son funciones **internas**: se corren
desde la CLI y no están expuestas en internet. La bodega —crear productos, cambiar precios, mover
stock y archivar— y las entregas también son solo de quien administra. Cobrar o anular una venta lo
hace quien la hizo, o quien administra.

## En el teléfono

La app se puede instalar en la pantalla de inicio: trae `manifest.webmanifest` y sus íconos, y
abre en pantalla completa sin barra del navegador.

## El logo

El original está en `design/alita-logo.jpeg` —fuera de `public/`, para que no se suba en cada
despliegue— y de ahí salen los cuatro archivos que sí se sirven: `public/alita.png` (con fondo
transparente, el que se ve en la cabecera y en el login), `public/favicon.png` y los dos
`public/icono-*.png` del manifest. Estos tres últimos llevan fondo claro a propósito: el dibujo es
negro y ni la pestaña del navegador ni la pantalla de inicio garantizan algo claro detrás. Si algún
día cambia la ilustración, se reemplaza el original y se rehacen los cuatro desde ahí.

## Lo que costó cada tanda

Al agregar stock —y al crear un producto con stock inicial— se puede anotar **cuánto se pagó por esa
tanda**. El dato queda en el movimiento de bodega, junto a las porciones que entraron, y con eso cada
porción sabe lo que valió.

Es opcional: si no se sabe en el momento, se deja en blanco. Pero conviene anotarlo desde ya, porque
los informes de ganancia que se hagan más adelante solo podrán contar desde el día en que el dato
empezó a existir.

## Mantenimiento

Funciones internas, se corren desde la CLI y no están expuestas en internet:

```bash
npx convex run cash:recalcular          # rehace las cajas desde las ventas
npx convex run users:limpiarHuerfanos   # barre cajas y cargas de cuentas borradas
npx convex run expenses:sembrarCategorias   # crea las categorías de gasto iniciales
```

`sembrarCategorias` solo hace algo si todavía no hay ninguna: se corre una vez por deployment,
porque sin categorías no se puede anotar un gasto. Después se administran desde Gastos.

`limpiarHuerfanos` no toca una caja con plata ni una carga con stock: las informa para que alguien
decida, porque esas dos cosas existen fuera de la aplicación y borrarlas solo las escondería.

## Fiado

Una venta sin cliente se paga al contado y nace con `paidAt`. Una venta con cliente queda fiada y
`paidAt` se deja vacío: esa ausencia es la deuda. Cobrar es escribir la fecha, y el índice
`by_paidAt` devuelve de una sola pasada todo lo que sigue pendiente.

Los nombres viven en su propia tabla `customers`, que se llena sola al fiar y guarda el nombre en
minúsculas como clave, así que "marta" y "Marta" son la misma persona. El campo "Fiado a" sugiere
desde ahí, del más reciente al más antiguo, y muestra al lado cuánto debe cada uno.
