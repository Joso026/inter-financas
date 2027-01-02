import test from "node:test";
import assert from "node:assert/strict";
import { idsEstaveis, lerData, lerExtrato, lerValorBR } from "../dist/extrato-arquivo.js";
import { parear } from "../dist/transferencias.js";

const OFX1 = `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>Banco Teste</FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>999<ACCTID>123-4</BANKACCTFROM><BANKTRANLIST>
<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>20270105120000[-3:BRT]\n<TRNAMT>-10.50\n<FITID>1\n<MEMO>Padaria &amp; Caf\u00e9\n</STMTTRN>
<STMTTRN>\n<TRNTYPE>CREDIT\n<DTPOSTED>20270106\n<TRNAMT>1500,00\n<FITID>2\n<NAME>PIX\n<MEMO>Fulano\n</STMTTRN>
<STMTTRN>\n<DTPOSTED>lixo\n<TRNAMT>1\n</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>987.65<DTASOF>20270107</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test("OFX antigo (sem fechar tags)", () => {
  const e = lerExtrato(OFX1);
  assert.deepEqual([e.formato, e.tipo, e.banco, e.numero, e.saldo, e.saldoEm, e.de, e.ate, e.ignoradas],
    ["ofx", "BANK", "Banco Teste", "123-4", 987.65, "2027-01-07", "2027-01-05", "2027-01-06", 1]);
  assert.deepEqual(e.lancamentos, [
    { data: "2027-01-05", valor: -10.5, descricao: "Padaria & Café" }, { data: "2027-01-06", valor: 1500, descricao: "PIX - Fulano" }]);
});

test("OFX em XML, cartão e arquivo com duas contas", () => {
  const xml = '<?xml version="1.0"?><OFX><STMTRS><ACCTID>1</ACCTID><STMTTRN><DTPOSTED>20270105</DTPOSTED><TRNAMT>-1.00</TRNAMT><MEMO>A</MEMO></STMTTRN></STMTRS></OFX>';
  assert.equal(lerExtrato(xml).lancamentos[0].descricao, "A");
  assert.equal(lerExtrato(xml.replace(/STMTRS>/g, "CCSTMTRS>")).tipo, "CREDIT");
  assert.throws(() => lerExtrato(xml.replace("</OFX>", "<STMTRS><ACCTID>2</ACCTID></STMTRS></OFX>")), /mais de uma conta/);
});

test("CSV com preâmbulo, ponto e vírgula e aspas", () => {
  const e = lerExtrato('\ufeff Extrato Conta\r\nConta ;123\r\n\r\nData Lançamento;Histórico;Descrição;Valor;Saldo\r\n05/01/2027;Pix enviado;"Maria; Silva";-1.234,56;10,00\r\n06/01/2027;Pix recebido;João;50,00;60,00\r\nrodapé;;;;\r\n');
  assert.deepEqual(e.lancamentos.map((l) => [l.data, l.valor, l.descricao]), [["2027-01-05", -1234.56, "Pix enviado - Maria; Silva"], ["2027-01-06", 50, "Pix recebido - João"]]);
  assert.equal(e.ignoradas, 1);
  assert.equal(e.saldo, null);
});

test("CSV com vírgula e CSV com crédito e débito separados", () => {
  assert.equal(lerExtrato("Data,Valor,Identificador,Descrição\n05/01/2027,-12.50,abc,Mercado\n").lancamentos[0].valor, -12.5);
  assert.deepEqual(lerExtrato("Data;Histórico;Crédito;Débito\n05/01/27;A;;10,00\n05/01/27;B;20,00;\n").lancamentos.map((l) => l.valor), [-10, 20]);
});

test("arquivos que não servem dão erro claro", () => {
  assert.throws(() => lerExtrato("nada a ver"), /colunas/);
  assert.throws(() => lerExtrato("date,title,amount\n2027-01-05,Loja,10.00\n"), /fatura/);
  assert.throws(() => lerExtrato("Data;Descrição;Valor\n"), /lançamentos/);
});

test("valores e datas", () => {
  const casos = { "1.234,56": 1234.56, "1,234.56": 1234.56, "R$ -12,00": -12, "-R$ 12,00": -12, "(50,00)": -50, "10,00 D": -10, "10,00 C": 10, "1.200": 1200, "12.5": 12.5, "+7": 7, "": null, abc: null, "-": null };
  for (const [t, v] of Object.entries(casos)) assert.equal(lerValorBR(t), v, t);
  assert.equal(lerData("31/02/2027"), null);
  assert.equal(lerData("5/1/27"), "2027-01-05");
  assert.equal(lerData("2027-01-05T10:00:00"), "2027-01-05");
});

test("reimportar não duplica; dois lançamentos iguais no mesmo dia continuam dois", () => {
  const l = [{ data: "2027-01-05", valor: -5, descricao: "Café" }, { data: "2027-01-05", valor: -5, descricao: "Café" }, { data: "2027-01-06", valor: -5, descricao: "Café" }];
  const a = idsEstaveis("x", l);
  assert.equal(new Set(a).size, 3);
  assert.deepEqual(idsEstaveis("x", l), a);
  assert.equal(idsEstaveis("x", l.slice(2))[0], a[2]); // período que só cobre parte
  assert.notEqual(idsEstaveis("y", l)[0], a[0]);
});

test("pares: valor igual, contas diferentes, até 2 dias, um par por lançamento", () => {
  const m = (id, conta_id, data, valor) => ({ id, conta_id, data, valor });
  const lista = [m("s1", "a", "2027-01-05", -100), m("e1", "b", "2027-01-05", 100), m("e2", "b", "2027-01-06", 100),
    m("s2", "a", "2027-01-05", -50), m("e3", "a", "2027-01-05", 50), m("e4", "b", "2027-01-08", 50)];
  assert.deepEqual(parear(lista).map((p) => [p.saida.id, p.entrada.id]), [["s1", "e1"]]);
  assert.deepEqual(parear(lista, new Set(["s1|e1"])).map((p) => [p.saida.id, p.entrada.id]), [["s1", "e2"]]);
});
