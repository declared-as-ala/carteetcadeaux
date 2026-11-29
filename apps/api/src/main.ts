import { createApp } from './bootstrap';
import { loadConfig } from './config';

async function main() {
  const cfg = loadConfig();
  const app = await createApp(cfg);
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  console.log(`API Carte et Cadeaux sur :${port} (${cfg.nodeEnv}, mail=${cfg.mailTransport})`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : 'erreur au demarrage'); process.exit(1); });
