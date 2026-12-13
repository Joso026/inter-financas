// Copia o Chart.js para public/vendor (na Vercel os arquivos estáticos saem de public/).
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("public/vendor", { recursive: true });
copyFileSync("node_modules/chart.js/dist/chart.umd.min.js", "public/vendor/chart.umd.min.js");
