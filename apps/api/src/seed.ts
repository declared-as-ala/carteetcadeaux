/* Seed de DEMONSTRATION - refuse de tourner en production. Deux commerces distincts pour tester l'isolation. */
import { PrismaClient } from '@prisma/client';

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') throw new Error('Seed interdit en production (staging : ALLOW_DEMO_SEED=true)');
  const prisma = new PrismaClient();
  const mk = async (slug: string, name: string, primary: string, accent: string, offer: string, reward: string, managerEmail: string, staffEmail: string) => {
    const m = await prisma.merchant.upsert({
      where: { slug }, update: {},
      create: {
        slug, name, primaryColor: primary, accentColor: accent, status: 'ACTIVE', subscriptionStatus: 'TRIAL', offerText: offer,
        termsText: `Programme de fidélité ${name} : un achat éligible payé = un tampon. Dix tampons = ${reward}. Sans expiration automatique. Le cadeau n’ajoute aucun tampon. Données de démonstration.`,
        program: { create: { threshold: 10, rewardLabel: reward, eligibilityText: 'Un achat éligible payé', activatedAt: new Date() } },
      },
    });
    for (const [email, role, firstName] of [[managerEmail, 'MANAGER', 'Gérant'], [staffEmail, 'STAFF', 'Salarié']] as const) {
      const u = await prisma.user.upsert({ where: { normalizedEmail: email }, update: {}, create: { email, normalizedEmail: email, firstName, emailVerifiedAt: new Date() } });
      await prisma.membership.upsert({ where: { merchantId_userId: { merchantId: m.id, userId: u.id } }, update: {}, create: { merchantId: m.id, userId: u.id, role } });
    }
    return m;
  };
  await mk('cafe-jasmin', 'Café Jasmin', '#0F4C3A', '#B87333', 'Dix cafés payés = un café offert', 'Un café offert', 'gerant.jasmin@demo.test', 'salarie.jasmin@demo.test');
  await mk('boulangerie-ble-dore', 'Boulangerie Blé Doré', '#7A2E1D', '#D9A441', 'Dix baguettes payées = une baguette offerte', 'Une baguette offerte', 'gerant.ble@demo.test', 'salarie.ble@demo.test');
  await prisma.user.upsert({ where: { normalizedEmail: 'admin@demo.test' }, update: {}, create: { email: 'admin@demo.test', normalizedEmail: 'admin@demo.test', firstName: 'Admin', emailVerifiedAt: new Date(), isPlatformAdmin: true } });
  await prisma.user.upsert({ where: { normalizedEmail: 'client@demo.test' }, update: {}, create: { email: 'client@demo.test', normalizedEmail: 'client@demo.test', firstName: 'Alaa', emailVerifiedAt: new Date() } });
  console.log('Seed OK : cafe-jasmin, boulangerie-ble-dore, admin@demo.test (MFA a enrôler), client@demo.test');
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
