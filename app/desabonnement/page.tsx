import type { Metadata } from 'next';
import Desabonnement from './Desabonnement';

export const metadata: Metadata = { title: 'Ne plus recevoir d’e-mail — Diémé Kunda', robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await searchParams;
  const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  return <Desabonnement jeton={un(p.j)} categorie={un(p.c)} />;
}
