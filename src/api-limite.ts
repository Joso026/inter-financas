// Endpoints do limite por dia, das contas a vencer e do simulador "posso comprar?". Nada aqui grava dados.
import { api } from "./api.js";
import { sugerirFixos } from "./analise.js";
import { calcularLimite, simularCompra } from "./calculo-limite.js";
import { dadosLimite, situacaoLimite } from "./limite.js";
import { fecharSemana, situacaoSemana } from "./guardar.js";
import { projetar } from "./projecao.js";
import { hojeISO, inicioMes } from "./datas.js";
import { ErroHttp, inteiro, numero } from "./http.js";

const MAX_MESES = 24;

api.get("/api/limite", async () => {
  const [situacao, sugestoes, semana] = await Promise.all([situacaoLimite(), sugerirFixos(), situacaoSemana(hojeISO())]);
  // Fixo sem cadastro deixa o limite alto demais: a tela avisa.
  return { ...situacao, semana: fecharSemana(semana, situacao.limite), gastosSemCadastro: sugestoes.filter((s) => s.tipo === "gasto").length };
});

api.get("/api/simular", async ({ url }) => {
  const p = url.searchParams;
  const valor = numero(p.get("valor"), "valor", true)!;
  if (valor < 0.01 || valor > 10_000_000) throw new ErroHttp(400, "Informe um valor maior que zero");
  const parcelas = inteiro(p.get("parcelas"), "parcelas") ?? 1;
  if (parcelas < 1 || parcelas > MAX_MESES) throw new ErroHttp(400, `As parcelas devem ficar entre 1 e ${MAX_MESES}`);

  const dados = await dadosLimite();
  const mesAtual = inicioMes(dados.hoje);
  const pedido = p.get("inicio");
  if (pedido && !/^\d{4}-(0[1-9]|1[0-2])$/.test(pedido)) throw new ErroHttp(400, "inicio deve ser AAAA-MM");
  const inicio = pedido ? `${pedido}-01` : mesAtual;
  if (inicio < mesAtual || inicio > inicioMes(mesAtual, 12)) throw new ErroHttp(400, "A primeira parcela deve ser deste mês até 12 meses à frente");

  const ultimo = inicioMes(inicio, parcelas - 1);
  let meses = 6;
  while (meses < MAX_MESES && inicioMes(mesAtual, meses) < ultimo) meses++;
  const proj = await projetar({ meses, ganhosVariaveis: p.get("ganhosVariaveis") !== "0" });
  const simulacao = simularCompra(
    [{ competencia: proj.mes.competencia, saldo: proj.mes.saldoFimMes }, ...proj.futuro.map((f) => ({ competencia: f.competencia, saldo: f.saldoFinal }))],
    { valor, parcelas, inicio });

  // A parcela deste mês é tratada como paga hoje: sai do saldo antes de qualquer recebimento.
  const parcelaAgora = simulacao.linhas[0].parcela;
  return {
    valor, parcelas, inicio, ...simulacao,
    parcela: Math.max(...simulacao.linhas.map((l) => l.parcela)),
    limiteAntes: calcularLimite(dados),
    limiteDepois: calcularLimite({ ...dados, saldo: dados.saldo - parcelaAgora }),
  };
});
