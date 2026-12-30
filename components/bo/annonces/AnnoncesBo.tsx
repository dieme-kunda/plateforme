'use client';
// Les bonnes nouvelles, côté équipe (maquette 12, contrat du socle § 3.4) : relire et suivre les annonces que les familles
// ont demandées. Ouvert par #annonces dans « Activités et annonces ».
// - « Prêtes à publier » : la famille a relu et validé ; la direction du pôle ou la Communication publie (publier_annonce).
// - « À relire avec la famille » : la famille a coché la case ; on prépare le texte avec elle (preparer_annonce) ; c'est
//   elle qui valide dans son espace. L'équipe ne valide jamais à sa place.
// - « Annoncées » : en ligne pour les membres (Actualités et Agenda), retirables à tout moment (retirer_annonce).
// Lecture : la table annonces_bonne_nouvelle (lecture seule, ouverte par la base à qui suit la demande et à la Communication) ;
// toute écriture passe par les fonctions. Jamais public, jamais de téléphone ni d'adresse exacte (la base le refuse).
// Sans le socle : `repli` (l'écran actuel « Annonces et événements »).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fonctionManquante, messageBase, publierAnnonce, retirerAnnonce } from '@/lib/bo/api';
import type { BonneNouvelle, EtatAnnonce } from '@/lib/bo/types';
import { BONNES_NOUVELLES, NIVEAUX_ANNONCE } from '@/lib/bo/lexique';
import { EnTetePage, Etiquette, Feuille, useBandeau } from '@/components/bo/commun';
import { ApercuAnnonce, FormAnnonce } from '@/components/espace/demande/Annonce';
import { I, jourMots } from '@/components/espace/demande/commun';
import '@/components/espace/demande/demande.css';

export const ACCROCHE = false;

type Ligne = { id: string; demande_id: string; nature: BonneNouvelle; etat: EtatAnnonce; niveau: 'prenoms' | 'prenoms_village'; titre: string | null;
  texte: string | null; date_evenement: string | null; heure: string | null; lieu_large: string | null; demandee_le: string;
  valide_famille_le: string | null; publiee_le: string | null; retiree_le: string | null };
type Dem = { id: string; numero: string | null; pole_id: string | null };

const COLS = 'id,demande_id,nature,etat,niveau,titre,texte,date_evenement,heure,lieu_large,demandee_le,valide_famille_le,publiee_le,retiree_le';

function Carte({ a, d, publier, retirer, preparer }: { a: Ligne; d?: Dem; publier?: () => void; retirer?: () => void; preparer?: () => void }) {
  return (
    <article className="ab-carte" aria-labelledby={`ab-${a.id}`}>
      <div className="ab-tete">
        <Etiquette type="mobiliser" mot="Bonne nouvelle" />
        {d?.numero && <a className="bo-lien" href={`#demande/${d.numero}`}>{d.numero}</a>}
        <span>{a.etat === 'publiee' && a.publiee_le ? `annoncée le ${jourMots(a.publiee_le)}`
          : a.etat === 'validee' && a.valide_famille_le ? `relue par la famille le ${jourMots(a.valide_famille_le)}`
          : `cochée par la famille le ${jourMots(a.demandee_le)}`}</span>
      </div>
      <h3 id={`ab-${a.id}`}>{a.titre || BONNES_NOUVELLES[a.nature]}</h3>
      {a.texte
        ? <div className="ab-apercus"><ApercuAnnonce titre={a.titre} texte={a.texte} date={a.date_evenement} heure={a.heure} lieu={a.lieu_large} /></div>
        : <p className="ed-meta">{BONNES_NOUVELLES[a.nature]} : le texte n’est pas encore préparé.</p>}
      {a.texte && <p className="ed-meta">Ce qu’on dit : {NIVEAUX_ANNONCE[a.niveau]}.</p>}
      <div className="ab-actions">
        {publier && <button type="button" className="ed-btn" onClick={publier}><I n="annonce" />Publier aux membres</button>}
        {preparer && <button type="button" className="ed-btn contour" onClick={preparer}><I n="crayon" />{a.texte ? 'Revoir le texte avec elle' : 'Préparer le texte avec elle'}</button>}
        {d?.numero && !publier && <a className="ed-btn contour" href={`#demande/${d.numero}`}><I n="demandes" />Ouvrir la demande</a>}
        {retirer && <button type="button" className="ed-lien" onClick={retirer}>Retirer l’annonce</button>}
      </div>
      {/* communication (30/12) : la Communication suit les annonces à relire ; l'équipe de la demande prépare le texte avec la famille */}
      {!preparer && !publier && (a.etat === 'demandee' || a.etat === 'a_relire') && <p className="ed-meta">L’accompagnant de la demande prépare le texte avec la famille ; elle le valide dans son espace. Il arrivera ensuite dans « Prêtes à publier ».</p>}
    </article>
  );
}

export default function AnnoncesBo({ repli }: { param?: string; repli: ReactNode }) {
  const sb = useMemo(() => createClient(), []);
  const { montrer } = useBandeau();
  const [l, setL] = useState<Ligne[] | null>(null);
  const [dem, setDem] = useState<Record<string, Dem>>({});
  const [absent, setAbsent] = useState(false);
  const [err, setErr] = useState('');
  const [prep, setPrep] = useState<Ligne | null>(null);
  const [aRetirer, setARetirer] = useState<Ligne | null>(null);
  const charger = useCallback(async () => {
    const depuis = new Date(Date.now() - 90 * 86400e3).toISOString();
    const { data, error } = await sb.from('annonces_bonne_nouvelle').select(COLS).gte('demandee_le', depuis).order('demandee_le', { ascending: false }).limit(200);
    if (error) { if (fonctionManquante(error)) setAbsent(true); else setErr(messageBase(error)); setL([]); return; }
    const lignes = (data as Ligne[]) ?? [];
    setL(lignes);
    const ids = [...new Set(lignes.map((x) => x.demande_id))];
    if (ids.length) {
      const { data: ds } = await sb.from('demandes').select('id,numero,pole_id').in('id', ids);
      setDem(Object.fromEntries(((ds as Dem[]) ?? []).map((x) => [x.id, x])));
    }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  if (absent) return <>{repli}</>;
  const publier = async (a: Ligne) => {
    setErr('');
    const { error } = await publierAnnonce(sb, a.id);
    if (error) { setErr(messageBase(error)); return; }
    montrer(a.date_evenement ? 'Annoncé aux membres : dans les Actualités et dans l’Agenda.' : 'Annoncé aux membres, dans les Actualités.');
    charger();
  };
  const retirer = async (a: Ligne) => {
    setErr('');
    const { error } = await retirerAnnonce(sb, a.id);
    setARetirer(null);
    if (error) { setErr(messageBase(error)); return; }
    montrer('Annonce retirée. Les membres ne la voient plus.');
    charger();
  };
  const pretes = (l ?? []).filter((a) => a.etat === 'validee');
  const aRelire = (l ?? []).filter((a) => a.etat === 'demandee' || a.etat === 'a_relire');
  const annoncees = (l ?? []).filter((a) => a.etat === 'publiee');
  const retirees = (l ?? []).filter((a) => a.etat === 'retiree').length;
  return (
    <div className="ab">
      <EnTetePage titre="Bonnes nouvelles" texte="Ce que les familles ont choisi d’annoncer aux membres. Rien ne part sans leur relecture ; jamais sur le site public." />
      {err && <p className="ed-erreur" role="alert">{err}</p>}
      {l === null ? <p className="bo-meta" role="status">Chargement…</p> : (<>
        <section className="ab-groupe" aria-labelledby="ab-pretes">
          <h2 id="ab-pretes">Prêtes à publier <span className="bo-meta">{pretes.length}</span></h2>
          <p>La famille a relu et validé le texte. La direction du pôle ou la Communication publie.</p>
          {pretes.length ? pretes.map((a) => <Carte key={a.id} a={a} d={dem[a.demande_id]} publier={() => publier(a)} retirer={() => setARetirer(a)} />)
            : <p className="ed-meta">Aucune annonce n’attend d’être publiée.</p>}
        </section>
        <section className="ab-groupe" aria-labelledby="ab-relire">
          <h2 id="ab-relire">À relire avec la famille <span className="bo-meta">{aRelire.length}</span></h2>
          <p>La famille a coché « Annoncer aux membres ». Préparez le texte avec elle : c’est elle qui le valide dans son espace.</p>
          {aRelire.length ? aRelire.map((a) => <Carte key={a.id} a={a} d={dem[a.demande_id]} preparer={dem[a.demande_id] ? () => setPrep(a) : undefined} retirer={dem[a.demande_id] ? () => setARetirer(a) : undefined} />)
            : <p className="ed-meta">Rien à relire pour l’instant.</p>}
        </section>
        <section className="ab-groupe" aria-labelledby="ab-annoncees">
          <h2 id="ab-annoncees">Annoncées aux membres <span className="bo-meta">{annoncees.length}</span></h2>
          <p>Dans les Actualités et l’Agenda des membres connectés. La famille ou l’équipe peut les retirer à tout moment.</p>
          {annoncees.length ? annoncees.map((a) => <Carte key={a.id} a={a} d={dem[a.demande_id]} retirer={() => setARetirer(a)} />)
            : <p className="ed-meta">Aucune annonce en ligne depuis trois mois.</p>}
          {retirees > 0 && <p className="ed-meta">{retirees > 1 ? `${retirees} annonces retirées` : 'Une annonce retirée'} depuis trois mois.</p>}
        </section>
      </>)}
      <p className="ed-regle"><I n="cadenas" /><span>Membres connectés seulement, jamais le site public. Ni téléphone, ni adresse exacte, ni photo sans l’accord de la famille.</span></p>

      <Feuille titre={prep?.texte ? 'Revoir le texte avec la famille' : 'Préparer le texte avec la famille'} sousTitre={prep ? BONNES_NOUVELLES[prep.nature] : undefined}
        ouverte={!!prep} fermer={() => setPrep(null)}>
        {prep && <FormAnnonce id={prep.id} nature={prep.nature} actuelle={prep} equipe
          fini={() => { setPrep(null); montrer('Texte prêt : la famille le relit dans son espace.'); charger(); }} annuler={() => setPrep(null)} />}
      </Feuille>
      <Feuille titre="Retirer l’annonce ?" ouverte={!!aRetirer} fermer={() => setARetirer(null)}
        pied={[<button key="n" type="button" className="bo-btn contour" onClick={() => setARetirer(null)}>Non, la garder</button>,
          <button key="o" type="button" className="bo-btn" onClick={() => aRetirer && retirer(aRetirer)}>Oui, retirer</button>]}>
        <p>{aRetirer?.etat === 'publiee' ? 'L’annonce et son événement disparaissent des Actualités et de l’Agenda des membres.' : 'L’annonce ne partira pas.'} La famille le voit dans son espace et peut la redemander.</p>
      </Feuille>
    </div>
  );
}
