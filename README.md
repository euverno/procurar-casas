# 🏠 Procurar Casas

Monitor de **casas para alugar** na **OLX** e no **Facebook Marketplace** que roda
sozinho e manda uma notificação no seu **WhatsApp/Telegram** quando aparece
anúncio novo.

Roda no computador (ou num servidor/VPS) — por isso funciona **mesmo com o
celular desligado**: quem procura é o robô, o celular só recebe a mensagem.

---

## Como funciona

```
agendador (a cada 30 min)
        │
        ▼
  abre o Chrome (Playwright)  ──►  OLX  +  Facebook Marketplace
        │
        ▼
  aplica filtros (preço, quartos, palavras proibidas)
        │
        ▼
  compara com o banco (SQLite) → só o que é NOVO
        │
        ▼
  envia WhatsApp / Telegram  ──►  seu celular 📱
```

- Cada anúncio é guardado por um id único → **nunca avisa a mesma casa duas vezes**.
- Se um site mudar o layout ou bloquear, o outro continua funcionando.
- Se a notificação falhar, o anúncio continua marcado como "pendente" e é
  reenviado na próxima rodada.

---

## Instalação (5 minutos)

```bash
cd "Documents/procurar casas."
npm install
npx playwright install chromium
```

## 1. Configurar

```bash
npm run setup
```

O assistente pergunta cidade, palavras-chave, preço máximo, quartos mínimos e
como você quer ser avisado. Ele gera o `config.json`.

Se preferir na mão, copie o exemplo:

```bash
cp config.example.json config.json
```

## 2. Testar sem notificar

```bash
npm run dry
```

Ele mostra no terminal os anúncios que encontrou. Se a OLX reclamar de captcha:

```bash
npm run headful   # abre o navegador visível para você resolver manualmente
```

Para conferir se a notificação chega no seu celular (sem esperar um anúncio real):

```bash
npm run test:notify
```

## 3. Facebook Marketplace (precisa de login)

O Marketplace não tem API pública — usamos um Chrome com a sua sessão salva.
Faça isso **uma vez**:

```bash
npm run login:facebook
```

Abre uma janela, você entra na conta normalmente, e a sessão fica guardada em
`data/chrome-profile`. O monitor reaproveita depois.

## 4. Rodar automático

```bash
npm run schedule:install        # a cada 30 minutos
npm run schedule:install 15     # ou a cada 15 minutos
npm run schedule:status
npm run schedule:remove
```

No macOS isso usa o `launchd`. Logs em `data/logs/monitor.log`.

> O computador precisa estar ligado (pode estar dormindo? não — precisa estar
> acordado). Para independência total do computador, veja "Rodar na nuvem".

---

## Notificações

### WhatsApp grátis pelo seu próprio número (recomendado) ✅

Sem bot de terceiros e sem custo: o robô conecta como um **dispositivo
vinculado** do seu WhatsApp (igual ao WhatsApp Web) e manda a notificação para
você mesmo ("Mensagens para mim mesmo").

```bash
npm run link:whatsapp
```

1. Abre um QR no terminal
2. No celular: **WhatsApp → Configurações → Dispositivos conectados → Conectar dispositivo**
3. Aponte a câmera — pronto, ele já manda uma mensagem de teste

A sessão fica salva em `data/whatsapp-auth/`. Não precisa parear de novo a cada
execução. Se o WhatsApp desconectar o dispositivo (acontece de vez em quando),
o erro aparece no log e basta rodar `npm run link:whatsapp` de novo.

> ⚠️ É uma conexão **não oficial** (protocolo do WhatsApp Web). Para mandar
> mensagem para você mesmo o risco é baixo, mas o WhatsApp pode desvincular o
> dispositivo de tempos em tempos. Não use para spam nem para terceiros.

Para trocar de número ou refazer o pareamento: `npm run link:whatsapp -- --force`.

### 🚫 WhatsApp grátis (CallMeBot) — indisponível no momento

> O CallMeBot está com o bot **lotado** e o WhatsApp vem bloqueando os números
> dele desde o fim de 2025. Se não conseguir adicionar o número, não é erro seu.
> Se um dia voltar: salve o número, mande `I allow callmebot to send me messages`,
> receba a API key e rode `npm run set:whatsapp -- +5511999999999 SUA_KEY`.

### Telegram (grátis, recomendado)

1. No Telegram, procure **@BotFather** → `/newbot` → escolha nome e usuário
2. Copie o token (`123456789:AAH...`)
3. Rode e mande um "oi" para o bot que você criou quando ele pedir:

```bash
npm run set:telegram -- 123456789:AAH...xyz
```

O script valida o token, descobre seu `chatId` sozinho, grava no `config.json`
e manda uma mensagem de teste. Também funciona passando o chatId na mão:

```bash
npm run set:telegram -- TOKEN 987654321
```

> Se o bot não achar seu chatId: abra o bot, mande uma mensagem e rode de novo.

### WhatsApp/SMS oficial (Twilio, pago)

```json
"notify": {
  "channel": "twilio",
  "twilio": {
    "accountSid": "AC...",
    "authToken": "...",
    "from": "+14155238886",
    "to": "+5511999999999",
    "whatsapp": true
  }
}
```

### Sem custo nenhum, sem configurar nada

`"channel": "console"` — só imprime no terminal/log.

> Segredos também podem vir de variáveis de ambiente
> (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `WHATSAPP_PHONE`, `WHATSAPP_APIKEY`,
> `TWILIO_*`), o que é melhor se você for versionar o projeto.

---

## Configuração das buscas

```json
{
  "name": "Casa 2q Zona Sul SP",
  "enabled": true,
  "sites": ["olx", "facebook"],
  "olx": {
    "category": "imoveis/aluguel",
    "state": "sp",
    "region": "sao-paulo-e-regiao",
    "query": "casa 2 quartos"
  },
  "facebook": { "city": "saopaulo", "query": "casa 2 quartos" },
  "filters": {
    "minPrice": 1200,
    "maxPrice": 3500,
    "minBedrooms": 2,
    "mustInclude": ["casa", "sobrado"],
    "mustExclude": ["kitnet", "república", "vaga de garagem"]
  }
}
```

- **`olx.url`** / **`facebook.url`**: cole a URL completa da busca (jeito mais
  seguro, porque os slugs de bairro mudam). Ex.:
  `https://www.olx.com.br/imoveis/aluguel/estado-sp/sao-paulo-e-regiao/pinheiros`
- **`maxPrice: null`** = sem limite.
- **`minBedrooms`**: só descarta quando o anúncio informa menos quartos.
- Várias buscas no mesmo `searches` → uma mensagem para cada uma.

## Comandos úteis

```bash
npm start                      # varredura + notificação
npm run dry                    # varredura sem notificar
npm run headful                # com navegador visível
npm run link:whatsapp          # pareia SEU WhatsApp (QR) e manda teste
npm run link:whatsapp -- --force  # parear de novo / trocar de número
npm run test:notify            # manda uma mensagem de teste pro seu celular
npm test                       # testa o parser/filtros (offline)
node src/index.js --site=olx   # só um site
node src/index.js --search=pinheiros
node src/index.js --debug      # salva print+HTML em data/debug/ quando falhar
node src/index.js --stats      # quantos anúncios já vistos
```

## Rodar 24h grátis no GitHub Actions (sem precisar do seu PC ligado)

O robô roda sozinho nos servidores do GitHub a cada 30 minutos. O estado
(anúncios já vistos, sessão do WhatsApp e cookies do Facebook) fica salvo
**criptografado** no branch `state` do próprio repositório — nada de senha ou
sessão fica exposto, mesmo com o repositório público.

> Por que público? Repositórios públicos têm minutos **ilimitados** no Actions.
> Em repositório privado o limite é 2.000 min/mês (com varredura a cada 30 min
> pode estourar; nesse caso use `cron: "0 */2 * * *"` no workflow).

### Passo a passo (uma vez)

1. Crie um repositório no GitHub (ex.: `procurar-casas`), **público**, vazio.
2. No seu Mac, dentro da pasta do projeto:

```bash
# 1) Cookies do Facebook (usa o login que já está em data/chrome-profile)
npm run export:fb

# 2) Gere uma chave forte e guarde uma cópia (ex.: gerenciador de senhas)
openssl rand -hex 24        # copie o valor gerado

# 3) Empacote o estado criptografado (config + banco + WhatsApp + Facebook)
STATE_KEY="COLE_A_CHAVE_AQUI" npm run state:pack
```

3. Envie o código e o estado inicial para o GitHub:

```bash
git init && git add -A && git commit -m "monitor de aluguéis"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/procurar-casas.git
git push -u origin main

# branch state (só o arquivo criptografado)
BLOB=$(git hash-object -w data/state.enc)
TREE=$(printf '100644 blob %s\tstate.enc\n' "$BLOB" | git mktree)
COMMIT=$(echo "estado inicial" | git commit-tree "$TREE")
git push origin "$COMMIT:refs/heads/state"
```

4. No GitHub: **Settings → Secrets and variables → Actions → New repository secret**
   - Nome: `STATE_KEY`
   - Valor: a mesma chave do passo 2

5. Aba **Actions → Monitor de aluguéis → Run workflow** para testar agora.
   Depois ele roda sozinho a cada 30 min (o GitHub pode atrasar alguns minutos).

6. Desligue o agendador local para não rodar duas vezes:

```bash
npm run schedule:remove
```

### Quando precisar renovar algo

- **Sessão do WhatsApp caiu** (o erro aparece no log do Actions):
  `npm run link:whatsapp` → `npm run export:fb` (opcional) →
  `STATE_KEY="..." npm run state:pack` → envie o novo `state.enc` para o branch
  `state` (repita os dois comandos de `git hash-object`/`git push` do passo 3).
- **Facebook pediu login de novo**: `npm run login:facebook` → `npm run export:fb`
  → `state:pack` → atualize o branch `state`.
- **Ver o que já foi notificado**: no GitHub, branch `state` é só o blob
  criptografado. Localmente, depois de restaurar, `node src/index.js --stats`.

> ⚠️ Em IP de datacenter (GitHub Actions) a OLX pode pedir captcha/403 e o
> Facebook pode pedir verificação extra. Se um dos dois bloquear, o outro
> continua funcionando e os erros aparecem no log da execução. Se o Facebook
> bloquear com frequência, dá para rodar só a OLX no Actions (`npm start` →
> `node src/index.js --site=olx` no workflow) e manter o Facebook no Mac, ou
> usar um aparelho sempre ligado em casa (Raspberry Pi / PC velho).

## Rodar em VPS/aparelho próprio (alternativa)

Para não depender do computador ligado:

1. Suba o projeto num VPS barato (Hetzner, Contabo, Oracle Free Tier) ou numa
   máquina em casa que fique ligada.
2. `npm install && npx playwright install --with-deps chromium`
3. Rode `npm run login:facebook` **na sua máquina** e copie a pasta
   `data/chrome-profile` para o servidor.
4. Agende com `cron`:

```cron
*/30 * * * * cd /caminho/procurar-casas && /usr/bin/node src/index.js >> data/logs/cron.log 2>&1
```

> ⚠️ IPs de datacenter são mais bloqueados pela OLX. Se for para nuvem, o
> Facebook costuma funcionar melhor que a OLX; em casa (IP residencial) os dois
> funcionam bem.

---

## Limites e cuidados (importante)

- **Facebook Marketplace não tem API.** A coleta depende do HTML e da sua sessão.
  Se o Facebook mudar o layout ou derrubar a sessão, o erro aparece no log e
  basta rodar `npm run login:facebook` de novo.
- **OLX/ZAP/VivaReal usam Cloudflare.** De IP residencial com Chrome real
  costuma passar; de datacenter pode vir 403/captcha.
- Use intervalos humanos (15–30 min, não segundos) para não ser bloqueado.
- O projeto é para **uso pessoal**. Respeite os termos de uso dos sites e a LGPD.
- Alternativa oficial: OLX e Facebook têm **alertas nativos de busca salva** —
  vale ativar em paralelo como rede de segurança.

## Estrutura

```
src/
  index.js            orquestra a varredura
  config.js           lê/valida o config.json
  browser.js          Chrome persistente (sessão do Facebook)
  db.js               SQLite nativo (dedupe)
  filters.js          preço / quartos / palavras
  notify.js           WhatsApp, Telegram, Twilio
  whatsapp-web.js     WhatsApp pelo seu número (Baileys)
  util.js             parse de preço, quartos, ids
  scrapers/
    olx.js
    facebook.js
    common.js         extração genérica de cards
scripts/
  setup.js            assistente de configuração
  login-facebook.js   login único
  export-fb-session.js exporta cookies do Facebook p/ GitHub Actions
  state.js            empacota/restaura o estado criptografado
  link-whatsapp.js    pareia seu WhatsApp (QR)
  schedule.js         agendamento (launchd)
.github/workflows/monitor.yml   robô rodando grátis no GitHub Actions
```
