/**
 * Small structural types shared by the edge functions.
 *
 * Functions import different supabase-js 2.x versions, so shared helpers
 * describe only the part of the client they use instead of importing one
 * version's classes.
 */

/** Any JSON value. */
export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

/** A database row or payload whose columns are read explicitly. */
export type Row = Record<string, unknown>;

export interface DbError {
  message: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

export interface DbResponse<T = unknown> {
  data: T | null;
  error: DbError | null;
  count?: number | null;
}

/** A query whose rows can still be shaped (ordered, limited) and awaited. */
export interface DbTransform<T = unknown> extends PromiseLike<DbResponse<T>> {
  select(columns?: string, options?: Record<string, unknown>): DbTransform<T>;
  order(column: string, options?: Record<string, unknown>): DbTransform<T>;
  limit(count: number): DbTransform<T>;
  single(): PromiseLike<DbResponse<T>>;
  maybeSingle(): PromiseLike<DbResponse<T>>;
}

/** A query that can also be filtered. */
export interface DbFilter<T = unknown> extends DbTransform<T> {
  eq(column: string, value: unknown): DbFilter<T>;
  neq(column: string, value: unknown): DbFilter<T>;
  gt(column: string, value: unknown): DbFilter<T>;
  gte(column: string, value: unknown): DbFilter<T>;
  lt(column: string, value: unknown): DbFilter<T>;
  lte(column: string, value: unknown): DbFilter<T>;
  is(column: string, value: unknown): DbFilter<T>;
  in(column: string, values: readonly unknown[]): DbFilter<T>;
}

/** One table: start a read or a write. */
export interface DbTable {
  select(columns?: string, options?: Record<string, unknown>): DbFilter;
  insert(values: unknown, options?: Record<string, unknown>): DbFilter;
  update(values: unknown, options?: Record<string, unknown>): DbFilter;
  upsert(values: unknown, options?: Record<string, unknown>): DbFilter;
  delete(options?: Record<string, unknown>): DbFilter;
}

/**
 * The part of a Supabase client that shared helpers need for table access.
 * The builder is deliberately opaque here: every supabase-js 2.x client fits
 * without the compiler having to compare its (very deep) generic types.
 * Use `table()` and `rpc()` below to work with it.
 */
export interface DbClient {
  from(table: string): unknown;
}

/** A client that is also used to call database functions. */
export interface DbRpcClient extends DbClient {
  rpc(fn: string, args?: Record<string, unknown>): unknown;
}

/** Starts a query on one table of the given client. */
export function table(client: DbClient, name: string): DbTable {
  return client.from(name) as DbTable;
}

/** Calls a database function on the given client. */
export function rpc(client: DbRpcClient, fn: string, args?: Record<string, unknown>): PromiseLike<DbResponse> {
  return client.rpc(fn, args) as PromiseLike<DbResponse>;
}
