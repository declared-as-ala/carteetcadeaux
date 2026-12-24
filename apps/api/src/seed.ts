/**
 * Seeds (idempotents, ne suppriment jamais de donnees).
 *
 *   node dist/seed.js admin   -> cree le Super Admin (production-safe)
 *   node dist/seed.js demo    -> donnees de DEMONSTRATION (exige ALLOW_DEMO_SEED=true)
 *
 * Aucun mot de passe n'est ecrit dans le depot. Sources, par ordre :
 *   admin : ADMIN_EMAIL (obligatoire) + ADMIN_INITIAL_PASSWORD (>= 12 car.) ; a defaut, un LIEN A USAGE UNIQUE
 *           de definition de mot de passe est affiche une seule fois dans la console de l'operateur.
 *   demo  : DEMO_PASSWORD (>= 12 car.) ; a defaut, un mot de passe aleatoire est genere et affiche une seule fois.
 * Les comptes / commerces de demonstration sont marques is_demo = true (separables des donnees reelles).
 */
import { NestFactory } from '@nestjs/core';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildModule } from './bootstrap';
import { loadConfig } from './config';
import { generateBackupCode, randomToken, sha256 } from './common/crypto';
import { EngineService } from './loyalty/engine.service';
import { hashPassword } from './auth/password';

const prisma = new PrismaClient();

const strongRandom = () => randomBytes(18).toString('base64url'); // 24 car., ~144 bits

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  if (!email.includes('@')) throw new Error('ADMIN_EMAIL est obligatoire (ex. ADMIN_EMAIL=admin@votre-domaine.fr)');
  const cfg = loadConfig();
  const existing = await prisma.user.findUnique({ where: { normalizedEmail: email } });
  if (existing?.passwordHash && existing.isPlatformAdmin) { console.log('Super Admin déjà configuré : aucune modification.'); return; }

  const pwd = process.env.ADMIN_INITIAL_PASSWORD;
  if (pwd && pwd.length < 12) throw new Error('ADMIN_INITIAL_PASSWORD : 12 caractères minimum');
  const user = await prisma.user.upsert({
    where: { normalizedEmail: email },
    update: { isPlatformAdmin: true },
    create: { email, normalizedEmail: email, firstName: 'Administrateur', isPlatformAdmin: true, emailVerifiedAt: new Date() },
  });
  if (pwd) {
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(pwd), passwordSetAt: new Date(), mustChangePassword: true } });
    console.log(`Super Admin créé : ${email} (mot de passe initial fourni par l'environnement ; changement exigé à la première connexion).`);
  } else {
    const token = randomToken(32);
    await prisma.passwordToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
    await prisma.passwordToken.create({ data: { userId: user.id, purpose: 'SETUP', tokenHash: sha256(token), expiresAt: new Date(Date.now() + cfg.passwordTokenTtlMin.SETUP * 60_000) } });
    console.log(`Super Admin créé : ${email}`);
    console.log('LIEN À USAGE UNIQUE (valable 72 h, à transmettre de façon sécurisée, ne pas conserver) :');
    console.log(`${cfg.publicBaseUrl}/reinitialiser?token=${token}&setup=1`);
  }
}

interface DemoMerchant {
  slug: string; name: string; primary: string; accent: string; offer: string; reward: string; key: string;
  customers: string[];
}
const MERCHANTS: DemoMerchant[] = [
  { slug: 'cafe-jasmin', name: 'Café Jasmin', primary: '#0B5743', accent: '#E45906', offer: 'Dix cafés payés = un café offert', reward: 'Un café offert', key: 'jasmin',
    customers: ['Camille', 'Karim', 'Léa', 'Sami', 'Inès', 'Hugo'] },
  { slug: 'boulangerie-ble-dore', name: 'Boulangerie Blé Doré', primary: '#7A2E1D', accent: '#D9A441', offer: 'Dix baguettes payées = une baguette offerte', reward: 'Une baguette offerte', key: 'ble',
    customers: ['Nora', 'Yanis', 'Elsa', 'Malik', 'Jade'] },
];

async function seedDemo() {
  if (process.env.ALLOW_DEMO_SEED !== 'true') throw new Error('Seed de démonstration refusé : définissez ALLOW_DEMO_SEED=true pour cet environnement.');
  const cfg = loadConfig();
  let password = process.env.DEMO_PASSWORD;
  let generated = false;
  if (password && password.length < 12) throw new Error('DEMO_PASSWORD : 12 caractères minimum');
  if (!password) { password = strongRandom(); generated = true; }
  const hash = await hashPassword(password);
  let newPasswords = 0;

  const ensureUser = async (email: string, firstName: string) => {
    let u = await prisma.user.findUnique({ where: { normalizedEmail: email } });
    if (!u) u = await prisma.user.create({ data: { email, normalizedEmail: email, firstName, emailVerifiedAt: new Date(), isDemo: true } });
    if (!u.isDemo && email.endsWith('@demo.test')) u = await prisma.user.update({ where: { id: u.id }, data: { isDemo: true } }); // domaine reserve aux tests
    if (!u.passwordHash && u.isDemo) { u = await prisma.user.update({ where: { id: u.id }, data: { passwordHash: hash, passwordSetAt: new Date() } }); newPasswords++; }
    return u;
  };

  const app = await NestFactory.createApplicationContext(buildModule(cfg), { logger: false });
  const engine = app.get(EngineService);
  const summary: string[] = [];

  for (const d of MERCHANTS) {
    const m = await prisma.merchant.upsert({
      where: { slug: d.slug }, update: { isDemo: true, primaryColor: d.primary, accentColor: d.accent }, // demo uniquement : suit la charte
      create: {
        slug: d.slug, name: d.name, primaryColor: d.primary, accentColor: d.accent, status: 'ACTIVE', subscriptionStatus: 'TRIAL', isDemo: true, offerText: d.offer,
        termsText: `Programme de fidélité ${d.name} : un achat éligible payé = un tampon. Dix tampons = ${d.reward}. Sans expiration automatique. Le cadeau n’ajoute aucun tampon. DONNÉES DE DÉMONSTRATION.`,
        program: { create: { threshold: 10, rewardLabel: d.reward, eligibilityText: 'Un achat éligible payé', activatedAt: new Date() } },
      },
    });
    const program = await prisma.loyaltyProgram.findFirstOrThrow({ where: { merchantId: m.id } });

    const team: { email: string; role: 'MANAGER' | 'STAFF'; first: string }[] = [
      { email: `gerant.${d.key}@demo.test`, role: 'MANAGER', first: 'Gérant' },
      { email: `salarie1.${d.key}@demo.test`, role: 'STAFF', first: 'Salarié 1' },
      { email: `salarie2.${d.key}@demo.test`, role: 'STAFF', first: 'Salarié 2' },
    ];
    const staffUsers: string[] = [];
    for (const t of team) {
      const u = await ensureUser(t.email, t.first);
      await prisma.membership.upsert({ where: { merchantId_userId: { merchantId: m.id, userId: u.id } }, update: {}, create: { merchantId: m.id, userId: u.id, role: t.role } });
      if (t.role === 'STAFF') staffUsers.push(u.id);
      summary.push(`${d.name.padEnd(22)} ${t.role === 'MANAGER' ? 'Gérant ' : 'Salarié'}  ${t.email}`);
    }

    // Clients de demonstration + cartes ; achats via le VRAI moteur (transaction, verrou, idempotence, journal immuable).
    // Plan : [0] 10 achats (cadeau disponible), [1] 10 achats + cadeau utilise, puis progressions variees.
    const plan = [10, 10, 7, 4, 2, 0];
    for (let i = 0; i < d.customers.length; i++) {
      const email = `client${i + 1}.${d.key}@demo.test`;
      const u = await ensureUser(email, d.customers[i]);
      let card = await prisma.loyaltyCard.findUnique({ where: { userId_merchantId: { userId: u.id, merchantId: m.id } } });
      if (!card) card = await prisma.loyaltyCard.create({ data: { userId: u.id, merchantId: m.id, programId: program.id, qrToken: randomToken(24), backupCode: generateBackupCode(10) } });
      const stampsWanted = plan[i] ?? 0;
      for (let n = 1; n <= stampsWanted; n++) {
        await engine.addPurchase({ userId: staffUsers[n % staffUsers.length], merchantId: m.id }, card.id, `demo-seed-${d.key}-c${i + 1}-p${n}`);
      }
      if (i === 1) {
        const reward = await prisma.reward.findFirst({ where: { cardId: card.id }, orderBy: { createdAt: 'asc' } });
        if (reward) await engine.redeemReward({ userId: staffUsers[0], merchantId: m.id }, reward.id, `demo-seed-${d.key}-c${i + 1}-redeem`);
      }
      summary.push(`${d.name.padEnd(22)} Client ${i + 1}  ${email}  (${stampsWanted >= 10 ? (i === 1 ? '10 achats, cadeau utilisé' : '10 achats, cadeau disponible') : `${stampsWanted} tampon(s)`})`);
    }
  }
  await app.close();

  console.log('Seed de démonstration terminé (idempotent). Comptes :');
  console.log(summary.join('\n'));
  if (newPasswords > 0) {
    if (generated) console.log(`\nMot de passe de démonstration (affiché une seule fois, commun aux comptes @demo.test) : ${password}`);
    else console.log('\nMot de passe de démonstration : celui de DEMO_PASSWORD.');
  } else console.log('\nMots de passe inchangés (comptes déjà initialisés).');
}

/**
 * Offres validees : mensuel 20 DT (Tunisie, TND) et 20 EUR (Europe), 3 jours gratuits, reglement manuel.
 * Idempotent : apercu par defaut, ecriture seulement avec --apply ; une offre existante (meme code) n est jamais dupliquee
 * ni modifiee (elle reste editable dans l administration). Aucun abonnement existant n est touche.
 */
export const VALIDATED_PLANS = [
  { code: "mensuel-tn", name: "Formule mensuelle", description: "Tunisie : 3 jours gratuits, puis 20 DT par mois. Règlement manuel (virement ou autre moyen convenu).", interval: "MONTHLY" as const, priceCents: 20000, currency: "TND" as const, trialDays: 3, sortOrder: 10 },
  { code: "mensuel-eu", name: "Formule mensuelle", description: "Europe (France, Belgique) : 3 jours gratuits, puis 20 € par mois. Règlement manuel (virement ou autre moyen convenu).", interval: "MONTHLY" as const, priceCents: 2000, currency: "EUR" as const, trialDays: 3, sortOrder: 20 },
];
const V6_PLANS = [
  { code: 'trimestriel-tn', name: 'Formule trimestrielle', periodMonths: 3, sortOrder: 20, currency: 'TND' as const, priceCents: 60000, description: 'Tunisie : 7 jours gratuits, puis 60 DT pour 3 mois, soit 20 DT/mois. Règlement manuel.' },
  { code: 'annuel-tn', name: 'Formule annuelle', periodMonths: 12, sortOrder: 21, currency: 'TND' as const, priceCents: 200000, description: 'Tunisie : 7 jours gratuits, puis 200 DT pour 12 mois. 2 mois offerts. Règlement manuel.' },
  { code: 'trimestriel-eu', name: 'Formule trimestrielle', periodMonths: 3, sortOrder: 22, currency: 'EUR' as const, priceCents: 6000, description: 'Europe : 7 jours gratuits, puis 60 € pour 3 mois, soit 20 €/mois. Règlement manuel.' },
  { code: 'annuel-eu', name: 'Formule annuelle', periodMonths: 12, sortOrder: 23, currency: 'EUR' as const, priceCents: 20000, description: 'Europe : 7 jours gratuits, puis 200 € pour 12 mois. 2 mois offerts. Règlement manuel.' },
];
async function seedPlansV6(apply: boolean) {
  const features = ['Cartes clients illimitées', 'Éditeur visuel de carte', 'QR code et affiches à télécharger', 'Scanner sur téléphone', 'Statistiques', 'Campagnes et coupons', 'Comptes salariés', 'Support par ticket'];
  for (const p of V6_PLANS) {
    if (await prisma.plan.findUnique({ where: { code: p.code } })) { console.log(`= ${p.code} existe déjà : inchangée`); continue; }
    console.log(`${apply ? '+' : '~'} ${p.code} : ${p.priceCents / (p.currency === 'TND' ? 1000 : 100)} ${p.currency} pour ${p.periodMonths} mois, 7 jours d essai${apply ? '' : ' (aperçu, relancer avec --apply)'}`);
    if (apply) await prisma.plan.create({ data: { ...p, interval: p.periodMonths === 12 ? 'YEARLY' : 'MONTHLY', trialDays: 7, features, isPublic: true, active: true } });
  }
  // Les offres mensuelles historiques ne sont plus proposees aux nouvelles souscriptions ; les contrats existants ne changent pas.
  const hidden = await prisma.plan.updateMany({ where: { code: { in: ['mensuel-tn', 'mensuel-eu'] }, isPublic: true }, data: apply ? { isPublic: false } : {} });
  console.log(`${apply ? '-' : '~'} ${apply ? hidden.count : 'offres mensuelles'} retirée(s) de la vitrine publique (contrats existants inchangés)`);
}
async function seedPlans(apply: boolean) {
  const features = ["Cartes clients illimitées", "Éditeur visuel de carte", "QR code et affiches à télécharger", "Scanner sur téléphone", "Statistiques", "Campagnes et coupons", "Comptes salariés", "Support par ticket"];
  for (const p of VALIDATED_PLANS) {
    const ex = await prisma.plan.findUnique({ where: { code: p.code } });
    if (ex) { console.log(`= ${p.code} existe déjà (${ex.priceCents} ${ex.currency}, ${ex.trialDays} j) : inchangée`); continue; }
    console.log(`${apply ? "+" : "~"} ${p.code} : ${p.priceCents / (p.currency === "TND" ? 1000 : 100)} ${p.currency}/mois, ${p.trialDays} jours d essai${apply ? "" : " (aperçu, relancer avec --apply)"}`);
    if (apply) await prisma.plan.create({ data: { ...p, features, isPublic: true, active: true } });
  }
  const t = await prisma.platformSetting.findUnique({ where: { key: "trial.days" } });
  if (!t) { console.log(`${apply ? "+" : "~"} réglage trial.days = 3`); if (apply) await prisma.platformSetting.create({ data: { key: "trial.days", value: 3 } }); }
  else console.log(`= réglage trial.days = ${JSON.stringify(t.value)} (inchangé)`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === 'admin') await seedAdmin();
  else if (cmd === 'demo') await seedDemo();
  else if (cmd === 'plans') await seedPlans(process.argv.includes('--apply'));
  else if (cmd === 'plans-v6') await seedPlansV6(process.argv.includes('--apply'));
  else throw new Error('Usage : node dist/seed.js <admin|demo|plans|plans-v6 [--apply]>');
  await prisma.$disconnect();
}
main().catch(async (e) => { console.error(e instanceof Error ? e.message : e); await prisma.$disconnect(); process.exit(1); });
