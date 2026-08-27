# alita

Registro de ventas e inventario para maní tostado con cáscara.

- **Ventas** — arma la venta tocando productos, ajusta cantidades, anota cliente y nota, y al registrarla el inventario se descuenta solo. Abajo queda el historial del día con su total.
- **Inventario** — crea el producto (nombre, porción en gramos o unidades, precio), súmale porciones cuando llega una tanda, ajusta el conteo cuando algo no cuadra y mira cuánto queda en cada cáscara.

Precios en pesos chilenos, sin decimales.

## Stack

| Pieza | Qué usa |
| --- | --- |
| Interfaz | Vue 3 + Vite + TypeScript |
| Estilos | Tailwind CSS v4 (`@theme` con la paleta del maní) |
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
  schema.ts     tablas products, stockMoves y sales
  products.ts   crear, editar, sumar stock, ajustar conteo, archivar
  sales.ts      registrar venta (descuenta stock), ventas del día, anular
src/
  lib/convex.ts composables useQuery / useMutation sobre ConvexClient
  lib/format.ts moneda CLP, horas, rango del día, etiquetas de porción
  components/   SalesScreen, InventoryScreen, ProductForm, ProductRow, ShellGauge
```

## Cómo se cuenta el stock

El producto define su porción —250 g, 1 unidad— y el inventario cuenta **porciones listas para
vender**. Vender una porción descuenta una porción. Cada movimiento (entrada, ajuste, venta) queda
guardado en `stockMoves` con el stock que quedó, así que la historia del inventario es reconstruible.

## Desplegar en Vercel

```bash
npx convex deploy   # publica las funciones al deployment de producción
vercel              # o conecta el repo de GitHub desde el panel de Vercel
```

En el proyecto de Vercel hay que definir `VITE_CONVEX_URL` con la URL del deployment de producción de
Convex.
