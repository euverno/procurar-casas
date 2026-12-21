#!/usr/bin/env node
/**
 * Agenda a varredura automática no macOS (launchd).
 * Assim o monitor roda sozinho mesmo com o celular desligado —
 * o celular só recebe a notificação.
 *
 *   npm run schedule:install [-- 30]   (intervalo em minutos, padrão 30)
 *   npm run schedule:status
 *   npm run schedule:remove
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

const LABEL = "com.procurarcasas.monitor";
const PLIST = resolve(homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const PROJECT = resolve(import.meta.dirname, "..");
const LOGS = resolve(PROJECT, "data/logs");

function plistXml(intervalMinutes) {
  const node = process.execPath;
  const script = resolve(PROJECT, "src/index.js");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${node}</string>
    <string>${script}</string>
  </array>
  <key>WorkingDirectory</key><string>${PROJECT}</string>
  <key>StartInterval</key><integer>${intervalMinutes * 60}</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${LOGS}/monitor.log</string>
  <key>StandardErrorPath</key><string>${LOGS}/monitor.err.log</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
    <key>NODE_ENV</key><string>production</string>
  </dict>
</dict>
</plist>
`;
}

const cmd = process.argv[2] ?? "status";
const minutes = Number(process.argv[3] ?? 30);

if (cmd === "install") {
  if (!existsSync(resolve(PROJECT, "config.json"))) {
    console.error("Crie o config.json antes: npm run setup");
    process.exit(1);
  }
  mkdirSync(LOGS, { recursive: true });
  mkdirSync(resolve(homedir(), "Library/LaunchAgents"), { recursive: true });
  writeFileSync(PLIST, plistXml(minutes));

  try {
    execFileSync("launchctl", ["unload", PLIST], { stdio: "ignore" });
  } catch {}
  execFileSync("launchctl", ["load", PLIST], { stdio: "inherit" });

  console.log(`
✔ Agendado: a cada ${minutes} min, mesmo com o celular desligado.
  plist:  ${PLIST}
  logs:   ${LOGS}/monitor.log

  Testar agora:  launchctl start ${LABEL}
  Ver status:    npm run schedule:status
  Cancelar:      npm run schedule:remove
`);
} else if (cmd === "remove") {
  try {
    execFileSync("launchctl", ["unload", PLIST], { stdio: "ignore" });
  } catch {}
  if (existsSync(PLIST)) unlinkSync(PLIST);
  console.log("✔ Agendamento removido.");
} else {
  try {
    const out = execFileSync("launchctl", ["list"], { encoding: "utf8" });
    const line = out.split("\n").find((l) => l.includes(LABEL));
    if (line) console.log(`Ativo (PID/último status, código): ${line.trim()}`);
    else console.log("Não está agendado. Rode: npm run schedule:install");
  } catch {
    console.log("Não consegui consultar o launchctl.");
  }
  console.log(existsSync(PLIST) ? `plist existe: ${PLIST}` : "plist não encontrado");
}
