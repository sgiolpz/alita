/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as auto from "../auto.js";
import type * as cash from "../cash.js";
import type * as customers from "../customers.js";
import type * as expenses from "../expenses.js";
import type * as formato from "../formato.js";
import type * as holdings from "../holdings.js";
import type * as mensajes from "../mensajes.js";
import type * as products from "../products.js";
import type * as sales from "../sales.js";
import type * as users from "../users.js";
import type * as vehicles from "../vehicles.js";
import type * as weights from "../weights.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  auto: typeof auto;
  cash: typeof cash;
  customers: typeof customers;
  expenses: typeof expenses;
  formato: typeof formato;
  holdings: typeof holdings;
  mensajes: typeof mensajes;
  products: typeof products;
  sales: typeof sales;
  users: typeof users;
  vehicles: typeof vehicles;
  weights: typeof weights;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
