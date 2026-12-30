'use client';
// Communication et Culture (30/12, constat P31-2) : la Ma journée du pôle Culture montre son travail : « Mots à vérifier (n) »
// (mots proposés par les membres ou repris de lexiques) et « Langues / villages à trier (n) ». Base : taches_culture()
// (communication.sql) : rien pour qui n'est pas du pôle, rien si la fonction manque.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { CarteAction } from '@/components/bo/commun';

type Taches = { mots: number; mots_membres: number; plus_ancien: string | null; langues: number; villages: number; direction: boolean };
export type CarteCulture = { cle: string; mot: string; titre: string; texte: string; precision?: string; vers: string; action: string };

const depuis = (iso: string | null) => {
  if (!iso) return undefined;
  const j = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  return j <= 0 ? 'proposé aujourd’hui' : j === 1 ? 'proposé hier' : `le plus ancien attend depuis ${j} jours`;
};

/** Les cartes du pôle Culture (relues au retour sur l'onglet). */
export function useCartesCulture(actif: boolean): CarteCulture[] {
  const [t, setT] = useState<Taches | null>(null);
  useEffect(() => {
    if (!actif) { setT(null); return; }
    let fini = false;
    const lire = () => createClient().rpc('taches_culture').then(({ data, error }) => { if (!fini) setT(error ? null : (data as Taches | null)); });
    lire();
    const vis = () => { if (document.visibilityState === 'visible') lire(); };
    document.addEventListener('visibilitychange', vis);
    return () => { fini = true; document.removeEventListener('visibilitychange', vis); };
  }, [actif]);
  if (!t) return [];
  const c: CarteCulture[] = [];
  if (t.mots > 0) c.push({ cle: 'mots', mot: 'Mots en joola', titre: `Mots à vérifier (${t.mots})`,
    precision: t.mots_membres ? depuis(t.plus_ancien) : undefined,
    texte: t.mots_membres ? `${t.mots_membres} proposé${t.mots_membres > 1 ? 's' : ''} par des membres : vérifiez l’orthographe et le sens avec les anciens, puis publiez ou dites pourquoi non. La personne est prévenue.`
      : 'Repris de lexiques publiés : vérifiez l’orthographe et le sens avec les anciens avant de publier.',
    vers: '#mots/attente', action: 'Vérifier les mots' });
  if (t.langues + t.villages > 0) c.push({ cle: 'listes', mot: 'Listes', titre: `Langues / villages à trier (${t.langues + t.villages})`,
    precision: [t.langues && `${t.langues} langue${t.langues > 1 ? 's' : ''}`, t.villages && `${t.villages} village${t.villages > 1 ? 's' : ''}`].filter(Boolean).join(', '),
    texte: 'Écrits par les familles hors des listes : corrigez l’orthographe et validez, rattachez à une langue mère, fusionnez un doublon ou écartez.',
    vers: t.langues ? '#listes' : '#villages', action: 'Trier' });
  return c;
}

/** Le groupe « Culture » de Ma journée (numérotation à la suite des autres groupes). */
export function GroupeCulture({ cartes, depart }: { cartes: CarteCulture[]; depart: number }) {
  if (!cartes.length) return null;
  return (
    <section className="bo-j-groupe" aria-labelledby="bo-j-culture">
      <h2 id="bo-j-culture" className="bo-j-groupe-t">Culture <span className="bo-j-compte neutre">{cartes.length}<span className="bo-sr"> {cartes.length > 1 ? 'choses' : 'chose'}</span></span>
        <small>pôle Culture & Patrimoine</small></h2>
      <div className="bo-j-cartes">
        {cartes.map((c, i) => (
          <CarteAction key={c.cle} type="lire" motType={c.mot} numero={depart + i + 1} precision={c.precision} titre={c.titre} texte={c.texte}
            action={{ mot: c.action, href: c.vers, icone: 'chevron' }} />))}
      </div>
    </section>
  );
}
