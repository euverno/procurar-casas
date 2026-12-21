#!/usr/bin/env node
/** Teste rápido do parser/filtros, sem internet. Rode: node scripts/selftest.js */
import assert from "node:assert/strict";
import { parseCard } from "../src/scrapers/common.js";
import { matchesFilters } from "../src/filters.js";
import { classifyListing } from "../src/classify.js";
import { buildMessage } from "../src/notify.js";
import { parsePrice, parseBedrooms, idFromUrl } from "../src/util.js";

let ok = 0;
const test = (name, fn) => {
  try {
    fn();
    ok++;
    console.log(`✔ ${name}`);
  } catch (err) {
    console.error(`✘ ${name}\n  ${err.message}`);
    process.exitCode = 1;
  }
};

test("preço pt-BR", () => {
  assert.equal(parsePrice("R$ 1.234,56 /mês"), 1234.56);
  assert.equal(parsePrice("R$3.200"), 3200);
  assert.equal(parsePrice("Aluguel R$ 950"), 950);
  assert.equal(parsePrice("sem preço"), null);
});

test("quartos", () => {
  assert.equal(parseBedrooms("Casa com 3 quartos"), 3);
  assert.equal(parseBedrooms("apto 2 qts, 60m²"), 2);
  assert.equal(parseBedrooms("imóvel amplo"), null);
});

test("id da url", () => {
  assert.equal(idFromUrl("https://sp.olx.com.br/x/casa-aluguel-1234567890"), "1234567890");
  assert.equal(idFromUrl("https://www.facebook.com/marketplace/item/987654321/"), "987654321");
});

test("card da OLX", () => {
  const l = parseCard(
    {
      href: "https://sp.olx.com.br/sao-paulo-e-regiao/imoveis/aluguel/casa-com-3-quartos-vila-madalena-1234567890",
      text: `Patrocinado
Casa para alugar com 3 quartos e 2 vagas - Vila Madalena
R$ 3.200 /mês
Vila Madalena, São Paulo - SP
Casa • 3 quartos • 2 banheiros • 120m²`,
      img: "https://img/1.jpg",
      label: "",
    },
    "olx",
  );
  assert.equal(l.price, 3200);
  assert.equal(l.bedrooms, 3);
  assert.match(l.title, /Casa para alugar/);
  assert.match(l.location, /Vila Madalena/);
  assert.equal(l.uid, "olx:1234567890");
});

test("card do Facebook", () => {
  const l = parseCard(
    {
      href: "https://www.facebook.com/marketplace/item/111222333/?ref=search",
      text: `R$ 2.500
Casa para alugar • 2 quartos • 70 m²
Pinheiros, São Paulo`,
      img: null,
      label: "Casa para alugar, R$ 2.500, São Paulo",
    },
    "facebook",
  );
  assert.equal(l.price, 2500);
  assert.equal(l.bedrooms, 2);
  assert.equal(l.uid, "facebook:111222333");
  assert.doesNotMatch(l.title, /R\$/);
});

test("filtro de preço máximo", () => {
  const r = matchesFilters({ title: "Casa 3 quartos", price: 3200 }, { maxPrice: 3000 });
  assert.equal(r.ok, false);
});

test("filtro de termo bloqueado", () => {
  const r = matchesFilters({ title: "Kitnet mobiliada", price: 900 }, { mustExclude: ["kitnet"] });
  assert.equal(r.ok, false);
});

test("filtro de quartos", () => {
  assert.equal(matchesFilters({ title: "Casa 1 quarto", price: 1500 }, { minBedrooms: 2 }).ok, false);
  assert.equal(matchesFilters({ title: "Casa 3 quartos", price: 1500 }, { minBedrooms: 2 }).ok, true);
  assert.equal(parseBedrooms("Casa 1Qto"), 1);
  // "2 quartos, sendo 1 quarto suíte" tem 2 quartos (não pode ser barrado por "1 quarto")
  assert.equal(parseBedrooms("Casa com 2 quartos, sendo 1 quarto suíte"), 2);
});

test("bairro como palavra inteira (pina ≠ campina) e sem acento", () => {
  const f = { mustInclude: ["pina"] };
  assert.equal(matchesFilters({ title: "Casa na Campina do Barreto" }, f).ok, false);
  assert.equal(matchesFilters({ title: "Casa no Pina" }, f).ok, true);
  assert.equal(matchesFilters({ title: "Casa em Setúbal" }, { mustInclude: ["setubal"] }).ok, true);
});

test("classificação casa / apartamento / kit", () => {
  assert.equal(classifyListing({ title: "Casa mobiliada em Piedade com 2 quartos" }), "casa");
  assert.equal(classifyListing({ title: "ALUGA-SE CASA COM 1º ANDAR" }), "casa");
  assert.equal(classifyListing({ title: "Alugo apartamento próximo ao mercado" }), "apartamento");
  assert.equal(classifyListing({ title: "ALUGA-SE APARTAMENTOS" }), "apartamento");
  assert.equal(classifyListing({ title: "Kitnet mobiliada no Pina" }), "kit");
  assert.equal(classifyListing({ title: "Studio para alugar" }), "kit");
  assert.equal(classifyListing({ title: "Quarto e sala em Setúbal" }), "kit");
  assert.equal(classifyListing({ title: "Flat 1 quarto" }), "kit");
  assert.equal(classifyListing({ title: "Espaço amplo 2 quartos", description: "Apartamento com suíte" }), "apartamento");
  assert.equal(classifyListing({ title: "2 QUARTOS NO PINA" }), "apartamento");
});

test("kitnet aceita 1 quarto sem liberar apartamento de 1 quarto", () => {
  const f = { minBedrooms: 2, kitMinBedrooms: 1 };
  assert.equal(matchesFilters({ title: "Kitnet no Pina", bedrooms: 1, price: 900 }, f).ok, true);
  assert.equal(matchesFilters({ title: "Studio mobiliado", price: 1100 }, f).ok, true);
  assert.equal(matchesFilters({ title: "Apartamento 1 quarto no Pina", bedrooms: 1, price: 1100 }, f).ok, false);
  assert.equal(matchesFilters({ title: "Apartamento 2 quartos no Pina", bedrooms: 2, price: 1400 }, f).ok, true);
  assert.equal(matchesFilters({ title: "Kitnet no Pina", price: 1600 }, { ...f, maxPrice: 1500 }).ok, false);
});

test("allowedTypes restringe a busca a um tipo", () => {
  const f = { allowedTypes: ["kit"], minBedrooms: 2, kitMinBedrooms: 1 };
  assert.equal(matchesFilters({ title: "Kitnet no Pina", bedrooms: 1, price: 1000 }, f).ok, true);
  assert.equal(matchesFilters({ title: "Casa no Pina", bedrooms: 2, price: 1000 }, f).ok, false);
});

test("mensagem de notificação", () => {
  const msg = buildMessage("Teste", [{ title: "Casa X", site: "olx", price: 2000, url: "https://a.b/c", location: "SP" }], (s) => s);
  assert.match(msg, /1 imóvel novo/);
  assert.match(msg, /R\$\s?2\.000/);
  assert.match(msg, /https:\/\/a\.b\/c/);
});

console.log(`\n${ok} teste(s) passaram${process.exitCode ? " (com falhas)" : ""}.`);
