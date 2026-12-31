// Loaded before the tests: teaches Node the app's "@/lib/x" import paths.
import { registerHooks } from "node:module";

const ROOT = new URL("../", import.meta.url);

registerHooks({
  resolve(spec, ctx, next) {
    return next(spec.startsWith("@/lib/") ? new URL(`${spec.slice(2)}.ts`, ROOT).href : spec, ctx);
  },
});
