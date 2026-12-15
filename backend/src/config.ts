import type { Context } from "hono";
import { loadConfig, type AppEnv, type Config, type Env } from "./env";

const cache = new WeakMap<Env, Config>();

/** Validated settings for this request's environment (computed once per isolate). */
export function config(c: Context<AppEnv>): Config {
  let cfg = cache.get(c.env);
  if (!cfg) {
    cfg = loadConfig(c.env);
    cache.set(c.env, cfg);
  }
  return cfg;
}
