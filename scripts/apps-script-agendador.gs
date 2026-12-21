/**************************************************************
 * Agendador externo do monitor (Google Apps Script)
 *
 * Por que existe: o agendador (cron) do GitHub Actions às vezes atrasa
 * horas ou simplesmente não dispara. Este script chama o workflow a cada
 * 30 minutos usando a API do GitHub, de graça, dentro da sua conta Google.
 *
 * Como usar (uma vez):
 *  1. Crie um token no GitHub com permissão só para este repositório:
 *     https://github.com/settings/personal-access-tokens/new
 *     - Repository access: Only select repositories -> procurar-casas
 *     - Permissions -> Repository permissions -> Actions: Read and write
 *       (Metadata: Read-only já vem marcado)
 *     - Gere e copie o token (ghp_... ou github_pat_...)
 *  2. Abra https://script.google.com -> Novo projeto
 *  3. Apague o conteúdo e cole este arquivo inteiro
 *  4. Configurações do projeto (engrenagem) -> Propriedades do script
 *     -> Adicionar: GITHUB_TOKEN = (cole o token)
 *  5. Execute a função `dispararMonitor` uma vez e autorize o script
 *  6. Triggers (relógio) -> Adicionar gatilho:
 *     - Função: dispararMonitor
 *     - Origem do evento: Baseado em tempo
 *     - Tipo: Minutos -> A cada 30 minutos
 *     - Salvar e autorizar
 *
 * O token fica só na sua conta Google. Se expirar (padrão 1 ano), gere
 * outro e atualize a propriedade GITHUB_TOKEN.
 **************************************************************/

const OWNER = "euverno";
const REPO = "procurar-casas";
const WORKFLOW = "monitor.yml";
const BRANCH = "main";

function dispararMonitor() {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) {
    throw new Error("Configure a propriedade GITHUB_TOKEN nas Configurações do projeto.");
  }
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`;
  const res = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    muteHttpExceptions: true,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    payload: JSON.stringify({ ref: BRANCH }),
  });
  const code = res.getResponseCode();
  Logger.log(`Dispatch ${code} ${res.getContentText()}`);
  if (code >= 300) throw new Error(`GitHub respondeu ${code}: ${res.getContentText()}`);
}
