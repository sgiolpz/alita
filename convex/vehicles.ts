import { ConvexError, v, type Infer } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUser } from "./auth";
import {
  CATEGORIAS,
  INTERVALO,
  KM_MAXIMO,
  categoriaDeVehiculo,
  patenteLimpia,
  proximaMantencion,
  tipoDeMovimiento,
} from "./auto";
import { conMayusculaInicial, diaLocal, esDia } from "./formato";

/*
 * El módulo Auto: los vehículos de la casa y todo lo que se gasta en ellos. Es de los
 * dos, como los gastos, así que basta con haber entrado para mirar y anotar.
 */

/** Cuántos archivos acompañan un movimiento, y cuánto pesa cada uno como máximo. */
const MAX_ARCHIVOS = 8;
const MAX_BYTES = 10 * 1024 * 1024;

// ============================== Consultas ==============================

/** Los vehículos con lo que importa de cada uno: kilometraje, mantenciones y gasto total. */
export const panel = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);

    const vehiculos = await ctx.db.query("vehicles").collect();
    const resumidos = await Promise.all(
      vehiculos.map(async (vehiculo) => resumir(vehiculo, await movimientosDe(ctx, vehiculo._id))),
    );

    // Los que se usan primero; dentro de cada grupo, por marca y modelo.
    return resumidos.sort((a, b) =>
      a.active === b.active
        ? `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, "es")
        : a.active
          ? -1
          : 1,
    );
  },
});

/** Un vehículo con su historia completa, de lo más nuevo a lo más viejo. */
export const detalle = query({
  args: { token: v.string(), vehicleId: v.id("vehicles") },
  handler: async (ctx, { token, vehicleId }) => {
    await requireUser(ctx, token);

    const vehiculo = await ctx.db.get(vehicleId);
    if (!vehiculo) return null;

    const movimientos = await movimientosDe(ctx, vehicleId);
    const conArchivos = await Promise.all(
      movimientos.map(async (m) => ({
        _id: m._id,
        kind: m.kind,
        category: m.category,
        day: m.day,
        km: m.km,
        milestone: m.milestone,
        description: m.description,
        provider: m.provider,
        parts: m.parts,
        supplies: m.supplies,
        laborCost: m.laborCost,
        partsCost: m.partsCost,
        amount: m.amount,
        notes: m.notes,
        createdAt: m.createdAt,
        files: await Promise.all(
          (m.files ?? []).map(async (archivo) => {
            const guardado = await ctx.db.system.get(archivo.storageId);
            return {
              storageId: archivo.storageId,
              name: archivo.name,
              url: await ctx.storage.getUrl(archivo.storageId),
              type: guardado?.contentType ?? "",
            };
          }),
        ),
      })),
    );

    return { vehiculo: resumir(vehiculo, movimientos), movimientos: conArchivos };
  },
});

/** Del más nuevo al más viejo; dentro de un mismo día, el último anotado primero. */
async function movimientosDe(ctx: QueryCtx, vehicleId: Id<"vehicles">) {
  const movimientos = await ctx.db
    .query("vehicleEvents")
    .withIndex("by_vehicle_day", (q) => q.eq("vehicleId", vehicleId))
    .order("desc")
    .collect();
  return movimientos.sort((a, b) =>
    a.day === b.day ? b.createdAt - a.createdAt : a.day < b.day ? 1 : -1,
  );
}

/**
 * Lo que se dice de un vehículo sin mirar su historia entera. Nada de esto se guarda:
 * sale de los movimientos cada vez, así corregir uno corrige todo lo demás.
 */
function resumir(vehiculo: Doc<"vehicles">, movimientos: Doc<"vehicleEvents">[]) {
  const mantenciones = movimientos.filter((m) => m.kind === "mantencion" && m.km !== undefined);

  // La última es la más reciente; si dos caen el mismo día, la de más kilómetros.
  const ultima =
    mantenciones.reduce<Doc<"vehicleEvents"> | null>((mejor, m) => {
      if (!mejor) return m;
      if (m.day !== mejor.day) return m.day > mejor.day ? m : mejor;
      return (m.km ?? 0) > (mejor.km ?? 0) ? m : mejor;
    }, null) ?? null;

  const kms = movimientos.map((m) => m.km).filter((km): km is number => km !== undefined);

  return {
    _id: vehiculo._id,
    brand: vehiculo.brand,
    model: vehiculo.model,
    year: vehiculo.year,
    plate: vehiculo.plate,
    color: vehiculo.color,
    vin: vehiculo.vin,
    notes: vehiculo.notes,
    interval: vehiculo.interval,
    active: vehiculo.active,
    // El número más alto que se anotó. La app no sigue el cuentakilómetros: es solo
    // lo último que se supo de él.
    ultimoKm: kms.length ? Math.max(...kms) : null,
    ultima: ultima
      ? { day: ultima.day, km: ultima.km!, milestone: ultima.milestone }
      : null,
    proxima: proximaMantencion(
      ultima ? { km: ultima.km!, milestone: ultima.milestone } : null,
      vehiculo.interval,
    ),
    total: movimientos.reduce((suma, m) => suma + m.amount, 0),
    cuantos: movimientos.length,
  };
}

// ============================== Vehículos ==============================

const datosDelVehiculo = {
  brand: v.string(),
  model: v.string(),
  year: v.number(),
  plate: v.string(),
  color: v.optional(v.string()),
  vin: v.optional(v.string()),
  notes: v.optional(v.string()),
  interval: v.optional(v.number()),
};

export const crearVehiculo = mutation({
  args: { token: v.string(), ...datosDelVehiculo },
  handler: async (ctx, { token, ...datos }) => {
    const quien = await requireUser(ctx, token);
    const limpio = await vehiculoLimpio(ctx, datos);

    return await ctx.db.insert("vehicles", {
      ...limpio,
      active: true,
      createdBy: quien._id,
      createdAt: Date.now(),
    });
  },
});

export const actualizarVehiculo = mutation({
  args: { token: v.string(), vehicleId: v.id("vehicles"), ...datosDelVehiculo },
  handler: async (ctx, { token, vehicleId, ...datos }) => {
    await requireUser(ctx, token);

    const vehiculo = await ctx.db.get(vehicleId);
    if (!vehiculo) throw new ConvexError("Ese vehículo ya no existe.");
    // Los opcionales que llegan vacíos quedan en undefined y el patch los borra.
    await ctx.db.patch(vehicleId, await vehiculoLimpio(ctx, datos, vehicleId));
  },
});

/** Archivar lo saca del panel sin perder su historia; se puede traer de vuelta. */
export const archivarVehiculo = mutation({
  args: { token: v.string(), vehicleId: v.id("vehicles"), active: v.boolean() },
  handler: async (ctx, { token, vehicleId, active }) => {
    await requireUser(ctx, token);

    const vehiculo = await ctx.db.get(vehicleId);
    if (!vehiculo) throw new ConvexError("Ese vehículo ya no existe.");
    await ctx.db.patch(vehicleId, { active });
  },
});

/** Solo se borra un vehículo sin historia: uno con gastos anotados se archiva. */
export const eliminarVehiculo = mutation({
  args: { token: v.string(), vehicleId: v.id("vehicles") },
  handler: async (ctx, { token, vehicleId }) => {
    await requireUser(ctx, token);

    const vehiculo = await ctx.db.get(vehicleId);
    if (!vehiculo) throw new ConvexError("Ese vehículo ya no existe.");

    const alguno = await ctx.db
      .query("vehicleEvents")
      .withIndex("by_vehicle_day", (q) => q.eq("vehicleId", vehicleId))
      .first();
    if (alguno) {
      throw new ConvexError("Tiene movimientos anotados. Archívalo para guardar su historia.");
    }
    await ctx.db.delete(vehicleId);
  },
});

async function vehiculoLimpio(
  ctx: QueryCtx,
  datos: {
    brand: string;
    model: string;
    year: number;
    plate: string;
    color?: string;
    vin?: string;
    notes?: string;
    interval?: number;
  },
  propio?: Id<"vehicles">,
) {
  const brand = conMayusculaInicial(datos.brand);
  if (!brand) throw new ConvexError("Escribe la marca.");
  const model = conMayusculaInicial(datos.model);
  if (!model) throw new ConvexError("Escribe el modelo.");

  const year = Math.round(datos.year);
  const tope = new Date().getFullYear() + 1; // los del año que viene ya se venden
  if (!Number.isFinite(year) || year < 1900 || year > tope) {
    throw new ConvexError(`El año va entre 1900 y ${tope}.`);
  }

  const plate = patenteLimpia(datos.plate);
  if (!/^[A-Z0-9]{4,8}$/.test(plate)) {
    throw new ConvexError("La patente lleva entre 4 y 8 letras y números, como BBCL12.");
  }
  // Dos fichas para el mismo auto partirían su historia en dos.
  const repetida = await ctx.db
    .query("vehicles")
    .withIndex("by_plate", (q) => q.eq("plate", plate))
    .first();
  if (repetida && repetida._id !== propio) {
    throw new ConvexError(`Ya hay un vehículo con la patente ${plate}.`);
  }

  const interval = Math.round(datos.interval ?? INTERVALO);
  if (!Number.isFinite(interval) || interval < 1_000 || interval > 100_000) {
    throw new ConvexError("Las mantenciones van cada 1.000 a 100.000 km.");
  }

  return {
    brand,
    model,
    year,
    plate,
    color: opcional(datos.color),
    vin: datos.vin?.trim() ? datos.vin.trim().toUpperCase() : undefined,
    notes: opcional(datos.notes),
    interval,
  };
}

// ============================== Movimientos ==============================

const archivo = v.object({ storageId: v.id("_storage"), name: v.string() });

const datosDelMovimiento = {
  kind: tipoDeMovimiento,
  category: v.optional(categoriaDeVehiculo),
  day: v.string(),
  km: v.optional(v.number()),
  milestone: v.optional(v.number()),
  description: v.string(),
  provider: v.optional(v.string()),
  parts: v.optional(v.string()),
  supplies: v.optional(v.string()),
  laborCost: v.optional(v.number()),
  partsCost: v.optional(v.number()),
  amount: v.optional(v.number()),
  notes: v.optional(v.string()),
  files: v.optional(v.array(archivo)),
  // El día de hoy depende de dónde se está: con esto se sabe si la fecha es futura.
  tzOffsetMinutes: v.number(),
};

// Como objeto, el validador respeta qué campos son opcionales.
const movimiento = v.object(datosDelMovimiento);
type DatosDelMovimiento = Infer<typeof movimiento>;

/** Para subir una foto o un comprobante: el navegador lo manda directo a esta dirección. */
export const urlDeSubida = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);
    return await ctx.storage.generateUploadUrl();
  },
});

export const anotar = mutation({
  args: { token: v.string(), vehicleId: v.id("vehicles"), ...datosDelMovimiento },
  handler: async (ctx, { token, vehicleId, ...datos }) => {
    const quien = await requireUser(ctx, token);

    const vehiculo = await ctx.db.get(vehicleId);
    if (!vehiculo) throw new ConvexError("Ese vehículo ya no existe.");

    const limpio = await movimientoLimpio(ctx, datos);
    return await ctx.db.insert("vehicleEvents", {
      vehicleId,
      ...limpio,
      createdBy: quien._id,
      createdAt: Date.now(),
    });
  },
});

/** Corregir un movimiento: se reemplaza entero, y los archivos que se quitaron se borran. */
export const corregir = mutation({
  args: { token: v.string(), eventId: v.id("vehicleEvents"), ...datosDelMovimiento },
  handler: async (ctx, { token, eventId, ...datos }) => {
    await requireUser(ctx, token);

    const anterior = await ctx.db.get(eventId);
    if (!anterior) throw new ConvexError("Ese movimiento ya no existe.");

    const limpio = await movimientoLimpio(ctx, datos);
    const siguen = new Set((limpio.files ?? []).map((a) => a.storageId as string));
    await borrarArchivos(
      ctx,
      (anterior.files ?? []).filter((a) => !siguen.has(a.storageId)),
    );

    await ctx.db.replace(eventId, {
      vehicleId: anterior.vehicleId,
      ...limpio,
      createdBy: anterior.createdBy,
      createdAt: anterior.createdAt,
      updatedAt: Date.now(),
    });
  },
});

export const borrarMovimiento = mutation({
  args: { token: v.string(), eventId: v.id("vehicleEvents") },
  handler: async (ctx, { token, eventId }) => {
    await requireUser(ctx, token);

    const movimiento = await ctx.db.get(eventId);
    if (!movimiento) throw new ConvexError("Ese movimiento ya no existe.");
    await borrarArchivos(ctx, movimiento.files ?? []);
    await ctx.db.delete(eventId);
  },
});

async function borrarArchivos(ctx: MutationCtx, archivos: { storageId: Id<"_storage"> }[]) {
  for (const { storageId } of archivos) {
    // Si ya no estaba, no hay nada que borrar.
    if (await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
  }
}

/**
 * Revisa un movimiento y lo deja listo para guardar. Cada tipo guarda solo lo suyo:
 * una compra no lleva mano de obra ni una mantención lleva categoría, aunque el
 * formulario mande el campo vacío.
 */
async function movimientoLimpio(
  ctx: QueryCtx,
  { tzOffsetMinutes, ...datos }: DatosDelMovimiento,
) {
  const kind = datos.kind;
  const taller = kind === "mantencion" || kind === "reparacion";

  if (!esDia(datos.day)) throw new ConvexError("Elige una fecha válida.");
  if (datos.day > diaLocal(Date.now(), tzOffsetMinutes)) {
    throw new ConvexError("La fecha no puede ser de un día que todavía no llega.");
  }

  const km = datos.km === undefined ? undefined : kilometros(datos.km);
  if (kind === "mantencion" && km === undefined) {
    throw new ConvexError("Anota el kilometraje de la mantención: de ahí sale la próxima.");
  }
  const milestone =
    kind === "mantencion" && datos.milestone !== undefined ? kilometros(datos.milestone) : undefined;
  if (milestone === 0) throw new ConvexError("La pauta tiene que ser mayor que cero.");

  const description = conMayusculaInicial(datos.description);
  if (!description && kind !== "mantencion") {
    throw new ConvexError(taller ? "Escribe qué se reparó." : "Escribe qué se compró o en qué se gastó.");
  }

  let category: DatosDelMovimiento["category"];
  if (!taller) {
    category = datos.category;
    if (!category) throw new ConvexError("Elige una categoría.");
    if (CATEGORIAS[category].tipo !== kind) {
      throw new ConvexError("Esa categoría no corresponde a este tipo de movimiento.");
    }
  }

  // En el taller, con desglose el total es la suma de las dos partes: nunca otro número.
  const laborCost = taller ? pesos(datos.laborCost) : undefined;
  const partsCost = taller ? pesos(datos.partsCost) : undefined;
  const amount =
    laborCost !== undefined || partsCost !== undefined
      ? (laborCost ?? 0) + (partsCost ?? 0)
      : pesos(datos.amount);
  if (amount === undefined) throw new ConvexError("Anota cuánto costó.");
  if (!taller && amount === 0) throw new ConvexError("El monto tiene que ser mayor que cero.");

  const files = datos.files ?? [];
  if (files.length > MAX_ARCHIVOS) {
    throw new ConvexError(`Se pueden adjuntar hasta ${MAX_ARCHIVOS} archivos por movimiento.`);
  }
  for (const adjunto of files) {
    const guardado = await ctx.db.system.get(adjunto.storageId);
    if (!guardado) throw new ConvexError("Uno de los archivos no terminó de subir. Inténtalo otra vez.");
    const tipo = guardado.contentType ?? "";
    if (!tipo.startsWith("image/") && tipo !== "application/pdf") {
      throw new ConvexError("Solo se adjuntan fotos o PDF.");
    }
    if (guardado.size > MAX_BYTES) throw new ConvexError("Cada archivo puede pesar hasta 10 MB.");
  }

  return {
    kind,
    category,
    day: datos.day,
    km,
    milestone,
    description,
    provider: opcional(datos.provider),
    parts: taller ? opcional(datos.parts) : undefined,
    supplies: kind === "mantencion" ? opcional(datos.supplies) : undefined,
    laborCost,
    partsCost,
    amount,
    notes: opcional(datos.notes),
    files: files.length
      ? files.map((a) => ({ storageId: a.storageId, name: a.name.trim().slice(0, 120) || "Archivo" }))
      : undefined,
  };
}

/** Un kilometraje entero y posible. */
function kilometros(km: number) {
  const entero = Math.round(km);
  if (!Number.isFinite(entero) || entero < 0 || entero > KM_MAXIMO) {
    throw new ConvexError("El kilometraje tiene que ser un número entre 0 y 2.000.000.");
  }
  return entero;
}

/** Pesos enteros, cero o más. Lo que no viene, no viene. */
function pesos(monto: number | undefined) {
  if (monto === undefined) return undefined;
  if (!Number.isInteger(monto) || monto < 0 || monto > 1_000_000_000) {
    throw new ConvexError("Los montos van en pesos enteros, sin centavos.");
  }
  return monto;
}

/** Un texto opcional: escrito queda limpio, vacío no se guarda. */
function opcional(texto: string | undefined) {
  const limpio = conMayusculaInicial(texto ?? "");
  return limpio || undefined;
}
