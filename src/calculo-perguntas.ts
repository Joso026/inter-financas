// Respostas da tela Perguntas: contas fixas sobre os lançamentos do período, sem IA. Sem banco aqui, para testar.
import { chaveLugar, ehDevolucao, lugarBruto } from "./texto.js";
import { inicioComum } from "./calculo-guardar.js";
import { diaNoMes, inicioMes, paraData, somarDias } from "./datas.js";

export interface Lancamento {
  data: string; descricao: string; valor: number;
  categoria_id: number | null; categoria: string | null; icone: string | null;
}
export interface Linha {
  rotulo: string; sub?: string; valor: number;
  sinal?: boolean;      // mostrar + ou −: o valor é uma diferença
  filtro?: string;      // link do Extrato
  total?: number;       // quanto o Extrato soma com esse filtro
}
export interface Resposta { frase: string; filtro?: string; total?: number; secoes: { titulo: string; linhas: Linha[] }[]; notas: string[] }

export interface Contexto {
  lancamentos: Lancamento[]; // do mês e dos 5 anteriores, só o que entra nos totais
  mes: string;               // AAAA-MM-01
  hoje: string;
  conta: string;             // id ou "dia_a_dia", para os links
  categoria?: string;        // id ou "sem"
}

export const PERGUNTAS: Record<string, { titulo: string; categoria: "nao" | "opcional" | "obrigatoria" }> = {
  "gastei-mais": { titulo: "Por que gastei mais (ou menos) neste mês?", categoria: "nao" },
  "categoria": { titulo: "Quanto gastei em uma categoria?", categoria: "obrigatoria" },
  "mudou": { titulo: "O que mudou desde o mês passado?", categoria: "nao" },
  "maiores": { titulo: "Quais foram os maiores gastos?", categoria: "opcional" },
  "lugares": { titulo: "Onde gastei mais?", categoria: "opcional" },
  "pequenos": { titulo: "Quanto somam os gastos pequenos?", categoria: "opcional" },
  "semana": { titulo: "Em que dia da semana gasto mais?", categoria: "opcional" },
  "entrou": { titulo: "Quanto entrou e de onde veio?", categoria: "nao" },
  "sobrou": { titulo: "Sobrou ou faltou dinheiro?", categoria: "nao" },
  "juros": { titulo: "Quanto paguei de juros e tarifas?", categoria: "nao" },
};

const LIMITE_PEQUENO = 30;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const arred = (v: number) => Math.round(v * 100) / 100;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const nomeMes = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]} de ${c.slice(0, 4)}`;
const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const qtd = (n: number, um = "lançamento", varios = "lançamentos") => `${n} ${n === 1 ? um : varios}`;
const soma = (l: Lancamento[]) => arred(Math.abs(l.reduce((s, t) => s + t.valor, 0)));
const pct = (parte: number, todo: number) => `${Math.round((parte / todo) * 100)}%`;
const nomeCat = (t: Lancamento) => t.categoria ? `${t.icone ?? ""} ${t.categoria}`.trim() : "Sem categoria";

function agrupar<K>(l: Lancamento[], chave: (t: Lancamento) => K): Map<K, Lancamento[]> {
  const m = new Map<K, Lancamento[]>();
  for (const t of l) { const k = chave(t); const g = m.get(k); if (g) g.push(t); else m.set(k, [t]); }
  return m;
}
const lugar = (t: Lancamento) => chaveLugar(t.descricao);
const nomeLugar = (g: Lancamento[]) => lugarBruto(g[0].descricao).replace(/\s+/g, " ");

export function responder(id: string, c: Contexto): Resposta {
  const fimMes = somarDias(inicioMes(c.mes, 1), -1);
  const parcial = c.mes === inicioMes(c.hoje) && c.hoje < fimMes;
  const ate = parcial ? c.hoje : fimMes;
  const entre = (de: string, a: string) => c.lancamentos.filter((t) => t.data >= de && t.data <= a);
  const comCategoria = (l: Lancamento[]) => !c.categoria ? l
    : l.filter((t) => c.categoria === "sem" ? t.categoria_id == null : t.categoria_id === Number(c.categoria));
  const gastosDe = (l: Lancamento[]) => l.filter((t) => t.valor < 0);

  const link = (extra: Record<string, string | number | null | undefined>, de = c.mes, a = ate) => {
    const p = new URLSearchParams({ classe: "totais", conta: c.conta, periodo: "personalizado", de, ate: a });
    for (const [k, v] of Object.entries(extra)) if (v != null && v !== "") p.set(k, String(v));
    return `#/extrato/${p}`;
  };
  const filtroCat = (id: number | null) => (id == null ? "sem" : id);

  const doMes = entre(c.mes, ate);
  const gastos = gastosDe(comCategoria(doMes));
  const total = soma(gastos);
  const quando = parcial ? `em ${nomeMes(c.mes)}, até dia ${Number(ate.slice(8))}` : `em ${nomeMes(c.mes)}`;
  const quandoV = parcial ? `${quando},` : quando; // no meio da frase, fecha a vírgula
  const vazio = (frase: string): Resposta => ({ frase, secoes: [], notas: [] });
  const linhaTx = (t: Lancamento): Linha => ({ rotulo: t.descricao, sub: `${dia(t.data)} · ${nomeCat(t)}`, valor: Math.abs(t.valor) });

  /** Link por texto só quando o Extrato, com essa busca, acha exatamente os mesmos lançamentos. */
  const linkLugar = (g: Lancamento[], universo: Lancamento[], tipo: string): Partial<Linha> => {
    const q = inicioComum(g.map((t) => lugarBruto(t.descricao)));
    if (q.length < 3) return {};
    const achados = universo.filter((t) => t.descricao.toLowerCase().includes(q.toLowerCase()));
    return achados.length === g.length ? { filtro: link({ q, tipo, categoria: tipo === "saida" ? c.categoria : null }), total: soma(g) } : {};
  };

  switch (id) {
    case "gastei-mais": {
      // Mês em andamento: compara com os mesmos dias do mês anterior, senão sempre pareceria que gastou menos.
      const antes = inicioMes(c.mes, -1);
      const ateAntes = parcial ? diaNoMes(antes, Number(ate.slice(8))) : somarDias(c.mes, -1);
      const gAntes = gastosDe(entre(antes, ateAntes));
      if (!gastos.length && !gAntes.length) return vazio(`Não há gastos ${quando} nem no período anterior.`);
      const totalAntes = soma(gAntes);
      const dif = arred(total - totalAntes);
      const a = agrupar(gastos, (t) => t.categoria_id), b = agrupar(gAntes, (t) => t.categoria_id);
      const linhas = [...new Set([...a.keys(), ...b.keys()])].map((k) => {
        const x = soma(a.get(k) ?? []), y = soma(b.get(k) ?? []);
        return { rotulo: nomeCat((a.get(k) ?? b.get(k))![0]), sub: `de ${brl(y)} para ${brl(x)}`, valor: arred(x - y), sinal: true,
          filtro: link({ tipo: "saida", categoria: filtroCat(k) }), total: x };
      });
      const subiram = linhas.filter((l) => l.valor > 0).sort((x, y) => y.valor - x.valor).slice(0, 5);
      const cairam = linhas.filter((l) => l.valor < 0).sort((x, y) => x.valor - y.valor).slice(0, 5);
      const base = parcial ? `nos mesmos dias de ${nomeMes(antes)}` : `em ${nomeMes(antes)}`;
      return {
        frase: dif === 0 ? `Você gastou ${brl(total)} ${quando}, o mesmo que ${base}.`
          : `Você gastou ${brl(total)} ${quando}: ${brl(Math.abs(dif))} a ${dif > 0 ? "mais" : "menos"} que ${base} (${brl(totalAntes)}).`,
        filtro: link({ tipo: "saida" }), total,
        secoes: [{ titulo: "O que subiu", linhas: subiram }, { titulo: "O que caiu", linhas: cairam }].filter((s) => s.linhas.length)
          .sort((s) => (dif < 0 && s.titulo === "O que caiu" ? -1 : 0)),
        notas: parcial ? ["O mês ainda está em andamento. Uma conta paga em outro dia pode mudar a comparação."] : [],
      };
    }

    case "categoria": {
      const exemplo = comCategoria(c.lancamentos)[0];
      const nome = c.categoria === "sem" ? "lançamentos sem categoria" : exemplo?.categoria ?? "essa categoria";
      if (!gastos.length) return vazio(`Você não gastou com ${nome} ${quando}.`);
      const tres = gastosDe(comCategoria(entre(inicioMes(c.mes, -3), somarDias(c.mes, -1))));
      const media = arred(soma(tres) / 3);
      return {
        frase: `Você gastou ${brl(total)} com ${nome} ${quando}, em ${qtd(gastos.length)}.`,
        filtro: link({ tipo: "saida", categoria: c.categoria }), total,
        secoes: [{ titulo: "Maiores lançamentos", linhas: [...gastos].sort((x, y) => x.valor - y.valor).slice(0, 5).map(linhaTx) }],
        notas: [tres.length ? `A média dos 3 meses anteriores é ${brl(media)} por mês.` : "Não há gastos nessa categoria nos 3 meses anteriores.",
          ...(parcial && tres.length ? ["O mês ainda está em andamento, e a média é de meses inteiros."] : [])],
      };
    }

    case "mudou": {
      const antes = inicioMes(c.mes, -1);
      const historico = gastosDe(entre(inicioMes(c.mes, -3), somarDias(c.mes, -1)));
      if (!historico.length) return vazio("Não há gastos nos meses anteriores para comparar.");
      const agora = agrupar(gastos, lugar), velhos = agrupar(historico, lugar);
      const passado = agrupar(historico.filter((t) => t.data >= antes), lugar);
      const ordenar = (l: Linha[]) => l.sort((x, y) => y.valor - x.valor).slice(0, 6);
      const novos = ordenar([...agora].filter(([k]) => !velhos.has(k)).map(([, g]) => ({
        rotulo: nomeLugar(g), sub: `${qtd(g.length)} · não aparecia nos 3 meses anteriores`, valor: soma(g), ...linkLugar(g, gastos, "saida") })));
      const sumiram = ordenar([...passado].filter(([k]) => !agora.has(k)).map(([, g]) => ({
        rotulo: nomeLugar(g), sub: `${qtd(g.length)} em ${nomeMes(antes)}`, valor: soma(g) })));
      const totalNovos = arred([...agora].filter(([k]) => !velhos.has(k)).reduce((s, [, g]) => s + soma(g), 0));
      return {
        frase: totalNovos > 0 ? `${brl(totalNovos)} dos gastos ${quandoV} foram em lugares novos.` : `Nenhum lugar novo apareceu nos gastos ${quando}.`,
        secoes: [{ titulo: "Apareceu agora", linhas: novos },
          { titulo: parcial ? "Ainda não apareceu neste mês" : "Não apareceu mais", linhas: sumiram }].filter((s) => s.linhas.length),
        notas: ["Os lugares são reconhecidos pelo nome que o banco envia. Se o nome mudar, o mesmo lugar pode aparecer como novo."],
      };
    }

    case "maiores": {
      if (!gastos.length) return vazio(`Não há gastos ${quando}.`);
      const top = [...gastos].sort((x, y) => x.valor - y.valor).slice(0, 10);
      return {
        frase: top.length === 1 ? `Só houve um gasto ${quando}, de ${brl(total)}.`
          : `Os ${top.length} maiores gastos somam ${brl(soma(top))}, ${pct(soma(top), total)} do que saiu ${quando}.`,
        filtro: link({ tipo: "saida", categoria: c.categoria }), total,
        secoes: [{ titulo: "Maiores gastos", linhas: top.map(linhaTx) }], notas: [],
      };
    }

    case "lugares": {
      if (!gastos.length) return vazio(`Não há gastos ${quando}.`);
      const grupos = [...agrupar(gastos, lugar).values()].sort((x, y) => soma(y) - soma(x));
      return {
        frase: `O lugar que mais levou dinheiro ${quandoV} foi “${nomeLugar(grupos[0])}”: ${brl(soma(grupos[0]))}, ${pct(soma(grupos[0]), total)} dos gastos.`,
        filtro: link({ tipo: "saida", categoria: c.categoria }), total,
        secoes: [{ titulo: "Onde o dinheiro foi", linhas: grupos.slice(0, 10).map((g) => ({
          rotulo: nomeLugar(g), sub: `${qtd(g.length, "vez", "vezes")} · ${nomeCat(g[0])}`, valor: soma(g), ...linkLugar(g, gastos, "saida") })) }],
        notas: [],
      };
    }

    case "pequenos": {
      const l = gastos.filter((t) => -t.valor <= LIMITE_PEQUENO);
      if (!l.length) return vazio(`Não há gastos de até ${brl(LIMITE_PEQUENO)} ${quando}.`);
      const grupos = [...agrupar(l, lugar).values()].sort((x, y) => soma(y) - soma(x)).slice(0, 8);
      return {
        frase: `Gastos de até ${brl(LIMITE_PEQUENO)} somam ${brl(soma(l))} ${quando}, em ${qtd(l.length)}: ${pct(soma(l), total)} do que você gastou.`,
        filtro: link({ tipo: "saida", categoria: c.categoria, max: LIMITE_PEQUENO }), total: soma(l),
        secoes: [{ titulo: "Onde eles se repetem", linhas: grupos.map((g) => ({ rotulo: nomeLugar(g), sub: qtd(g.length, "vez", "vezes"), valor: soma(g) })) }],
        notas: [],
      };
    }

    case "semana": {
      if (!gastos.length) return vazio(`Não há gastos ${quando}.`);
      const vezes = Array(7).fill(0) as number[];
      for (let d = c.mes; d <= ate; d = somarDias(d, 1)) vezes[paraData(d).getUTCDay()]++;
      const g = agrupar(gastos, (t) => paraData(t.data).getUTCDay());
      const linhas = [1, 2, 3, 4, 5, 6, 0].filter((k) => vezes[k]).map((k) => {
        const s = soma(g.get(k) ?? []);
        return { k, rotulo: SEMANA[k], sub: `${brl(s)} no total, em ${qtd(vezes[k], "dia", "dias")}`, valor: arred(s / vezes[k]) };
      });
      const maior = linhas.reduce((x, y) => (y.valor > x.valor ? y : x));
      return {
        frase: `O dia mais caro ${quandoV} é ${maior.rotulo}: em média ${brl(maior.valor)} por dia.`,
        filtro: link({ tipo: "saida", categoria: c.categoria }), total,
        secoes: [{ titulo: "Média por dia da semana", linhas: linhas.map(({ k: _, ...l }) => l) }],
        notas: ["Vale a data em que o banco registrou o gasto. Contas grandes, como aluguel, pesam no dia em que caem.",
          ...(parcial && Number(ate.slice(8)) < 14 ? ["Com menos de duas semanas no mês, ainda é cedo para ver um padrão."] : [])],
      };
    }

    case "entrou": {
      const l = doMes.filter((t) => t.valor > 0);
      if (!l.length) return vazio(`Nada entrou ${quando}.`);
      const grupos = [...agrupar(l, (t) => (ehDevolucao(t) ? "devolucao" : lugar(t))).values()].sort((x, y) => soma(y) - soma(x));
      const devolvido = soma(l.filter(ehDevolucao));
      return {
        frase: `Entraram ${brl(soma(l))} ${quando}, em ${qtd(l.length)}.`,
        filtro: link({ tipo: "entrada" }), total: soma(l),
        secoes: [{ titulo: "De onde veio", linhas: grupos.slice(0, 10).map((g) => ({
          rotulo: ehDevolucao(g[0]) ? "Estornos e devoluções" : nomeLugar(g), sub: `${qtd(g.length, "vez", "vezes")} · ${nomeCat(g[0])}`, valor: soma(g), ...linkLugar(g, l, "entrada") })) }],
        notas: [...(devolvido ? [`${brl(devolvido)} são estornos e Pix devolvidos: voltaram de gastos, não são renda.`] : []),
          ...(l.some((t) => t.categoria === "Empréstimos") ? ["Há empréstimo recebido nesse total. Ele entra na conta, mas não é renda."] : [])],
      };
    }

    case "sobrou": {
      const e = doMes.filter((t) => t.valor > 0), s = gastosDe(doMes);
      if (!e.length && !s.length) return vazio(`Não há lançamentos ${quando}.`);
      const r = arred(soma(e) - soma(s));
      return {
        frase: r === 0 ? `Entrou e saiu o mesmo valor ${quando}.` : r > 0 ? `Sobraram ${brl(r)} ${quando}.` : `Faltaram ${brl(-r)} ${quando}: saiu mais do que entrou.`,
        secoes: [{ titulo: "A conta", linhas: [
          { rotulo: "Entrou", valor: soma(e), filtro: link({ tipo: "entrada" }), total: soma(e) },
          { rotulo: "Saiu", valor: soma(s), filtro: link({ tipo: "saida" }), total: soma(s) },
        ] }],
        notas: ["Transferências entre suas contas e investimentos ficam de fora.", ...(parcial ? ["O mês ainda está em andamento."] : [])],
      };
    }

    case "juros": {
      const de = inicioMes(c.mes, -5);
      const l = gastosDe(entre(de, ate)).filter((t) => t.categoria === "Tarifas e juros");
      if (!l.length) return vazio(`Não achei juros nem tarifas de ${nomeMes(de)} a ${nomeMes(c.mes)}.`);
      const idCat = l[0].categoria_id;
      const meses = agrupar(l, (t) => inicioMes(t.data));
      return {
        frase: `Você pagou ${brl(soma(l))} em juros e tarifas de ${nomeMes(de)} a ${nomeMes(c.mes)}.`,
        filtro: link({ tipo: "saida", categoria: idCat }, de), total: soma(l),
        secoes: [
          { titulo: "Mês a mês", linhas: [...meses.keys()].sort().reverse().map((m) => {
            const fim = [somarDias(inicioMes(m, 1), -1), ate].sort()[0];
            return { rotulo: nomeMes(m), sub: qtd(meses.get(m)!.length), valor: soma(meses.get(m)!), filtro: link({ tipo: "saida", categoria: idCat }, m, fim), total: soma(meses.get(m)!) };
          }) },
          { titulo: "Maiores cobranças", linhas: [...l].sort((x, y) => x.valor - y.valor).slice(0, 5).map(linhaTx) },
        ],
        notas: ["Só entra o que o banco cobrou separado. Juros embutidos em parcela de empréstimo não aparecem aqui."],
      };
    }
  }
  throw new Error(`Pergunta desconhecida: ${id}`);
}
