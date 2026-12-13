// Função serverless da Vercel: todas as rotas /api/* chegam aqui (veja vercel.json).
// O código vem compilado de dist/ (o build da Vercel roda `npm run build` antes).
import { tratar } from "../dist/app.js";

export default async function handler(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  // Com o rewrite, a rota original vem em __rota; sem ele, req.url já é o caminho original.
  const rota = url.searchParams.get("__rota");
  const caminho = rota != null ? `/api/${rota}` : url.pathname;
  await tratar(req, res, { estaticos: false, caminho });
}
