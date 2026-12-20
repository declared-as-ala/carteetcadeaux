import type { Metadata } from 'next';
import { WhatsApp } from '@/components/WhatsApp';
import { SiteShell } from '@/components/SiteChrome';
import { getDict } from '@/lib/i18n-server';
import { PublicPlan, publicGet } from '@/lib/server-api';
import { SignupWizard } from './SignupWizard';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { title: t.signup.title, description: t.signup.lead, alternates: { canonical: '/inscription' } };
}
export default async function Signup() {
  const plans = (await publicGet<PublicPlan[]>('/v1/public/plans', 0));
  return <SiteShell narrow><SignupWizard plans={plans} /><div className="mt-4 text-center"><WhatsApp /></div></SiteShell>;
}
