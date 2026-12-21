#!/usr/bin/env node
import { loadConfig } from "./config.js";
import { Store } from "./db.js";
import { launchBrowser, closeBrowser } from "./browser.js";
import { runSearch } from "./scrapers/index.js";
import { matchesFilters, dedupeWithinRun } from "./filters.js";
import { buildDigestMessage, notify, notifyListings } from "./notify.js";
import { nowBr } from "./util.js";

const SITE_LABEL = { olx: "OLX", facebook: "Marketplace" };
const siteLabel = (s) => SITE_LABEL[s] ?? s;

/** Data e hora de Brasília (independente do fuso do servidor). */
const todayBr = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const hourBr = () =>
  Number(
    new Date()
      .toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false })
      .replace(/\D/g, ""),
  );

/**
 * Um resumo por dia (padrão: depois das 20h de Brasília) para você não perder
 * o que chegou, mesmo que as notificações individuais passem batido.
 */
async function maybeDailyDigest(cfg, store) {
  if (cfg.notify.channel === "console") return;
  const target = cfg.notify.dailySummaryHour ?? 20;
  const today = todayBr();
  if (store.getMeta("lastDigestDate") === today || hourBr() < target) return;

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const listings = store.listingsSince(since);
  if (listings.length) {
    await notify(cfg.notify, buildDigestMessage(listings, siteLabel));
    console.log(`  resumo diário enviado (${listings.length} imóvel(is))`);
  }
  store.setMeta("lastDigestDate", today);
}


/** minúsculas e sem acento (para --search=setubal achar "Setúbal"). */
const fold = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function parseArgs(argv) {
  const args = { dryRun: false, headful: false, sites: null, only: null, stats: false, debug: false };
  for (const a of argv.slice(2)) {
    if (a === "--dry-run" || a === "-n") args.dryRun = true;
    else if (a === "--headful" || a === "--headed") args.headful = true;
    else if (a === "--stats") args.stats = true;
    else if (a === "--debug") args.debug = true;
    else if (a.startsWith("--site=")) args.sites = a.split("=")[1].split(",");
    else if (a.startsWith("--search=")) args.only = a.split("=")[1].toLowerCase();
    else if (a === "--help" || a === "-h") args.help = true;
    else console.warn(`argumento ignorado: ${a}`);
  }
  return args;
}

const HELP = `
Procurar Casas — monitor de aluguel (OLX + Facebook Marketplace)

  npm start                 roda uma varredura e notifica os anúncios novos
  npm run dry               roda sem enviar notificação (mostra no terminal)
  npm run headful           abre o navegador visível (bom para depurar)
  node src/index.js --site=olx --search=pinheiros
  node src/index.js --stats mostra o que já foi visto

  login:facebook            abre o Chrome para logar no Facebook uma única vez
  setup                     assistente que cria o config.json
  schedule:install          agenda a varredura automática (a cada 30 min)
`;

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(HELP);
    return;
  }

  const cfg = loadConfig();
  const store = new Store("./data/state.db");

  if (args.stats) {
    const s = store.stats();
    console.log(`Anúncios já vistos: ${s.total}`);
    for (const row of s.bySite) console.log(`  ${SITE_LABEL[row.site] ?? row.site}: ${row.n}`);
    console.log(`Execuções registradas: ${s.runs}`);
    store.close();
    return;
  }

  const searches = cfg.searches
    .filter((s) => !args.sites || s.sites.some((x) => args.sites.includes(x)))
    .filter((s) => !args.only || fold(s.name).includes(fold(args.only)));

  if (!searches.length) {
    console.log("Nenhuma busca selecionada. Confira --site / --search no config.json.");
    store.close();
    return;
  }

  console.log(`\n=== Procurar Casas — ${nowBr()} ===`);
  console.log(`Canal de notificação: ${cfg.notify.channel}${args.dryRun ? " (simulação)" : ""}`);
  console.log(`Buscas ativas: ${searches.length}\n`);

  const runId = store.startRun();
  const allErrors = [];
  let totalFound = 0;
  let totalNew = 0;

  const browserCfg = { ...cfg.browser, headless: args.headful ? false : cfg.browser.headless };
  const runCfg = {
    ...cfg,
    debug: args.debug,
    dryRun: args.dryRun,
    isSeen: (uid) => store.has(uid),
    isChecked: (uid) => store.wasChecked(uid),
    markChecked: (uid, site) => store.markChecked(uid, site),
  };
  const context = await launchBrowser(browserCfg);

  try {
    for (const search of searches) {
      console.log(`▶ ${search.name}  [${search.sites.join(", ")}]`);
      const { listings, errors } = await runSearch(context, search, runCfg);
      allErrors.push(...errors.map((e) => ({ search: search.name, ...e })));
      totalFound += listings.length;

      const approved = dedupeWithinRun(listings).filter((l) => {
        const check = matchesFilters(l, search.filters);
        if (!check.ok) console.log(`  - descartado: ${check.reason} — ${l.title?.slice(0, 60)}`);
        return check.ok;
      });

      const fresh = approved.filter((l) => !store.has(l.uid));
      totalNew += fresh.length;

      if (!fresh.length) {
        console.log(`  nada novo (${approved.length} anúncio(s) já vistos)\n`);
        continue;
      }

      console.log(`  ${fresh.length} novo(s) de ${approved.length} aprovado(s)`);

      const limit = cfg.notify.maxItemsPerMessage ?? 8;
      const toSend = fresh.slice(0, limit);

      try {
        await notifyListings(cfg.notify, {
          searchName: search.name,
          listings: toSend,
          siteLabel,
          dryRun: args.dryRun,
        });
        // Em simulação não grava: assim o primeiro `npm start` de verdade ainda avisa.
        if (!args.dryRun) for (const l of fresh) store.add(l);
        console.log(args.dryRun ? "  notificação simulada ✔" : "  notificação enviada ✔", "\n");
      } catch (err) {
        console.error(`  falha ao notificar: ${err.message} (vou tentar de novo na próxima)`);
        allErrors.push({ search: search.name, site: "notify", message: err.message });
        console.log("");
      }
    }

    if (!args.dryRun) {
      try {
        await maybeDailyDigest(cfg, store);
      } catch (err) {
        console.error(`  falha no resumo diário: ${err.message}`);
        allErrors.push({ search: "resumo diário", site: "notify", message: err.message });
      }
    }
  } finally {
    await closeBrowser(context);
    store.finishRun(runId, { found: totalFound, newCount: totalNew, errors: allErrors });
  }

  console.log(`=== fim: ${totalFound} anúncio(s), ${totalNew} novo(s), ${allErrors.length} erro(s) ===\n`);
  if (allErrors.length) {
    for (const e of allErrors) console.log(` ! ${e.site} (${e.search}): ${e.message}`);
    console.log("");
  }
  store.close();

  // Código de saída diferente de zero só quando tudo falhou — evita alarme falso no agendador.
  process.exitCode = allErrors.length && !totalFound ? 1 : 0;
}

main().catch((err) => {
  console.error(`\nErro fatal: ${err.message}\n`);
  process.exitCode = 1;
});
