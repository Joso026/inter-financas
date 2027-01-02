// Tratamento das requisições, compartilhado pelo servidor local (server.ts) e pela função da Vercel (api/index.js).
import type { IncomingMessage, ServerResponse } from "node:http";
import { config } from "./config.js";
import { api, pluggy } from "./api.js";
import "./api-fixos.js";
import "./api-analises.js";
import "./api-plano.js";
import "./api-desafio.js";
import "./api-limite.js";
import "./api-dividas.js";
import "./api-contas.js";
import "./api-guardar.js";
import "./api-perguntas.js";
import { sincronizar } from "./sync.js";
import { cronAutorizado, login, loginAtivo, logout, sessaoValida, verificarConfiguracao } from "./auth.js";
import { ErroHttp, json, lerCorpo, servirArquivo } from "./http.js";
import { ehRotaWidget, resumoWidget, widgetAutorizado } from "./widget.js";

const PUBLICO = new URL("../public/", import.meta.url);
const CHART_JS = new URL("../node_modules/chart.js/dist/", import.meta.url);

/** Mesma origem: o Origin do navegador tem de bater com o host que recebeu a requisição. */
function origemPermitida(req: IncomingMessage): boolean {
  const origem = req.headers.origin;
  if (!origem) return true; // navegadores sempre mandam Origin em POST/PUT/DELETE; ausência = cliente não-navegador
  try {
    return new URL(origem).host === req.headers.host;
  } catch {
    return false;
  }
}

export async function sincronizarAgora() {
  return sincronizar(pluggy, config.itemIds);
}

export async function tratar(req: IncomingMessage, res: ServerResponse, opcoes: { estaticos: boolean; caminho?: string }): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const caminho = opcoes.caminho ?? url.pathname;
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  try {
    if (req.method !== "GET" && req.method !== "HEAD" && !origemPermitida(req)) {
      throw new ErroHttp(403, "Origem não permitida");
    }

    if (caminho.startsWith("/api/")) {
      // Rotas abertas: login, logout, estado da sessão, o agendador e o widget (cada um com sua própria checagem).
      if (caminho === "/api/login" && req.method === "POST") return json(res, 200, await login(req, res, (await lerCorpo(req)).senha));
      if (caminho === "/api/logout" && req.method === "POST") return json(res, 200, logout(req, res));
      if (caminho === "/api/sessao" && req.method === "GET") return json(res, 200, { loginAtivo, autenticado: sessaoValida(req) });
      if (caminho === "/api/cron/sincronizar") {
        if (!cronAutorizado(req)) throw new ErroHttp(401, "Não autorizado");
        const r = await sincronizarAgora();
        return json(res, 200, { ok: true, novas: r.novas, alertas: r.alertas });
      }

      if (ehRotaWidget(caminho) && req.method === "GET") {
        // Widget do celular: token próprio (WIDGET_TOKEN), só leitura deste resumo.
        if (!widgetAutorizado(req, caminho)) throw new ErroHttp(401, "Não autorizado");
        res.setHeader("Cache-Control", "no-store");
        return json(res, 200, await resumoWidget());
      }

      verificarConfiguracao();
      if (!sessaoValida(req)) throw new ErroHttp(401, "Faça login para continuar.");

      const rota = api.encontrar(req.method ?? "GET", caminho);
      if (!rota) throw new ErroHttp(404, "Rota não encontrada");
      const resultado = await rota.handler({ req, res, url, params: rota.params, corpo: () => lerCorpo(req, caminho.startsWith("/api/importar") ? 4_000_000 : undefined) });
      if (!res.headersSent) json(res, 200, resultado ?? { ok: true });
      return;
    }

    if (opcoes.estaticos && req.method === "GET") {
      if (caminho === "/vendor/chart.umd.min.js" && (await servirArquivo(res, CHART_JS, "chart.umd.min.js"))) return;
      if (await servirArquivo(res, PUBLICO, caminho === "/" ? "index.html" : caminho)) return;
    }
    throw new ErroHttp(404, "Não encontrado");
  } catch (e) {
    if (res.headersSent) return void res.end();
    if (e instanceof ErroHttp) return json(res, e.status, { erro: e.message });
    console.error(e);
    json(res, 500, { erro: "Erro interno" + (process.env.VERCEL ? "" : `: ${e instanceof Error ? e.message : String(e)}`) });
  }
}
