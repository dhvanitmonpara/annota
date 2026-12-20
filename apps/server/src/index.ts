import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";

const production = import.meta.url.endsWith(".js");
const root = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const app = buildApp(
  process.env.ANNOTA_DATA_DIR || root("../../../data/"),
  production ? root("../../web/dist/") : undefined,
);
const address = await app.listen({
  port: Number(process.env.API_PORT || (production ? 5173 : 5174)),
  host: "localhost",
});
console.log("Annota listening at", address);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void app.close());
