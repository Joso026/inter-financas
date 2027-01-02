import test from "node:test";
import assert from "node:assert/strict";
import { chaveLugar, ehDevolucao, lugarBruto } from "../dist/texto.js";
import { ehRegular } from "../dist/calculo-guardar.js";

const debito = (loja, cidade = "Belo Horizont") => `Compra no débito - ${loja.padEnd(22).slice(0, 22)}${cidade.padEnd(13).slice(0, 13)}Bra`;

test("lugar sem o tipo da operação e sem a cidade", () => {
  assert.equal(lugarBruto(debito("Padaria Boa")), "Padaria Boa");
  assert.equal(lugarBruto("Pix enviado  - Fulano De Tal"), "Fulano De Tal");
  assert.equal(lugarBruto("Netflix.com"), "Netflix.com");
  assert.equal(lugarBruto("Estorno - Compra cartão"), "Estorno - Compra cartão");
});

test("mesma loja com espaços diferentes é uma só; lojas diferentes não se misturam", () => {
  assert.equal(chaveLugar(debito("Ebn         *musica")), chaveLugar(debito("Ebn*musica")));
  assert.equal(chaveLugar(debito("Dl *google Google One ")), chaveLugar(debito("Dl *google Googleone 1")));
  assert.notEqual(chaveLugar(debito("Supermercado Azul")), chaveLugar(debito("Supermercado Verde")));
  assert.equal(chaveLugar("Pix enviado  - 123"), "123");
});

test("devolução é dinheiro que volta", () => {
  assert.ok(ehDevolucao({ descricao: "Pix enviado devolvido - Loja", valor: 10 }));
  assert.ok(ehDevolucao({ descricao: "Estorno - Compra cartão", valor: 10 }));
  assert.ok(!ehDevolucao({ descricao: "Pix recebido - Estorno Ltda", valor: 10 }));
  assert.ok(!ehDevolucao({ descricao: "Pix enviado devolvido - Loja", valor: -10 }));
});

test("assinatura regular passa; processador de pagamento não", () => {
  const c = (data, valor) => ({ data, valor, descricao: "x" });
  const hoje = "2027-01-02";
  assert.ok(ehRegular([c("2026-10-30", 9.99), c("2026-11-29", 9.99), c("2026-12-30", 9.99)], hoje, 0.02));
  assert.ok(ehRegular([c("2026-10-05", 39.9), c("2026-11-05", 44.9), c("2026-12-05", 44.9)], hoje));
  assert.ok(!ehRegular([c("2026-11-11", 100), c("2026-11-11", 16), c("2026-11-14", 139), c("2026-12-18", 189)], hoje));
  assert.ok(!ehRegular([c("2026-10-20", 47.99), c("2026-11-18", 27.5), c("2026-12-03", 36.66)], hoje));
  assert.ok(!ehRegular([c("2026-08-05", 9), c("2026-09-05", 9), c("2026-10-05", 9)], hoje)); // parou
});
