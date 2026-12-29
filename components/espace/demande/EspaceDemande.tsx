'use client';
// L'espace de la famille pour sa demande (maquettes 11 et 07c, version relais) : qui l'accompagne et le prochain point,
// « Écrire à [accompagnant] », ses démarches en étapes à cocher avec « Comment faire » et la carte « À montrer au guichet »,
// « Comment on vous accompagne », les bonnes nouvelles à annoncer, l'avis de fin en 3 boutons.
// Tout vient de espace_demande() (la base décide, l'écran suit). Si la base n'a pas encore le socle, ou si la demande n'a pas
// de démarches (un deuil garde sa page), on affiche `repli` : l'ancien suivi, sans rien changer.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { cocherDemarche, espaceDemande, fonctionManquante, messageBase, repondreDemarche } from '@/lib/bo/api';
import type { Demarche, EspaceDemande as Espace, EtatDemarche } from '@/lib/bo/types';
import { ZONES } from '@/lib/bo/lexique';
import '@/components/bo/commun/commun.css';
import './demande.css';
import { AutresDemarches, GuidePrincipal, type Actions, type BesoinEspace } from './GuideEtapes';
import SectionAnnonces from './Annonce';
import Avis from './Avis';
import { I, initiale, majuscule } from './commun';
import { OuvrirObjet } from '@/components/demandes/ObjetsJoints';

export type EtatSocle = { besoins: boolean; bilan: boolean };

const ICONE_ACC: Record<string, string> = { point_suivi: 'calendrier', relais: 'pole', orienter: 'lien-ext', expliquer: 'doc', mobiliser: 'annonce', rdv: 'horloge' };

export default function EspaceDemande({ demande, ouverte, sante, mineur, ecrire, repli, surSocle }: {
  demande: string;
  /** La demande est encore ouverte (sinon : lecture seule, plus de cases à cocher). */
  ouverte: boolean;
  /** Santé ou deuil : jamais d'annonce aux membres. */
  sante?: boolean;
  mineur?: boolean;
  /** Le seul chemin pour écrire à la maison depuis l'espace : le fil « Échanges avec la maison » (demande_messages). */
  ecrire: (texte: string) => Promise<boolean>;
  repli: ReactNode;
  surSocle?: (e: EtatSocle) => void;
}) {
  const sb = useMemo(() => createClient(), []);
  const [e, setE] = useState<Espace | null>(null);
  const [absent, setAbsent] = useState(false);
  const [appel, setAppel] = useState<'' | 'envoi' | 'fait'>('');
  const charger = useCallback(async () => {
    const { data, error } = await espaceDemande(sb, demande);
    if (error || !data) {
      // Pas de socle, ou demande que la base ne montre pas ici (proche suivi, ancien dossier) : l'ancien suivi reste
      if (error && !fonctionManquante(error) && !/introuvable/i.test(error.message)) console.warn('[espace_demande]', error.message);
      setAbsent(true); surSocle?.({ besoins: false, bilan: false }); return;
    }
    setE(data); setAbsent(false);
    surSocle?.({ besoins: (data.besoins ?? []).some((b) => (b.demarches ?? []).length > 0), bilan: !!data.bilan });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, demande]);
  useEffect(() => { charger(); }, [charger]);

  // Cocher : la case change tout de suite (pas de retour en haut), la base confirme, puis on relit l'espace
  const majLocale = (id: string, f: (d: Demarche) => Demarche) => setE((x) => x && ({
    ...x, besoins: x.besoins.map((b) => {
      const demarches = b.demarches.map((d) => (d.id === id ? f(d) : d));
      return { ...b, demarches, progression: { ...b.progression, faites: demarches.filter((d) => d.etat === 'fait').length } };
    }),
  }));
  const actions: Actions = {
    cocher: async (d, etat: EtatDemarche, motif) => {
      const avant = d;
      majLocale(d.id, (x) => ({ ...x, etat, bloque_motif: etat === 'bloque' ? motif : undefined }));
      const { error } = await cocherDemarche(sb, d.id, etat, motif);
      if (error) { majLocale(d.id, () => avant); return messageBase(error, 'Ce n’est pas enregistré. Réessayez.'); }
      charger();
    },
    repondre: async (d, reponse) => {
      const avant = d;
      majLocale(d.id, (x) => ({ ...x, reponse: reponse ?? undefined }));
      const { error } = await repondreDemarche(sb, d.id, reponse);
      if (error) { majLocale(d.id, () => avant); return messageBase(error, 'Ce n’est pas enregistré. Réessayez.'); }
      charger();
    },
  };

  if (absent) return <>{repli}</>;
  if (!e) return null;
  const besoins = (e.besoins ?? []).filter((b) => (b.demarches ?? []).length > 0) as BesoinEspace[];
  if (!besoins.length) return <>{repli}{e.bilan && <Avis demande={demande} bilan={e.bilan} recharger={charger} />}</>;

  // Le guide principal : le premier besoin que la famille mène elle-même ; les autres sont repliés dessous
  const principal = besoins.find((b) => !b.a_la_maison) ?? besoins[0];
  const autres = besoins.filter((b) => b.id !== principal.id);
  const toutes = besoins.flatMap((b) => b.demarches);
  const acc = e.demande.accompagnant ?? undefined;
  const pp = e.demande.prochain_point;
  const cestA = e.demande.c_est_a;
  // « Comment on vous accompagne » : ce qui est fait, puis ce qui est prévu ; un seul point de suivi à venir (le prochain)
  const accomp = (e.accompagnement ?? []).filter((a, i, l) => a.etat === 'fait' || a.type !== 'point_suivi'
    || l.findIndex((x) => x.etat !== 'fait' && x.type === 'point_suivi') === i)
    .sort((a, b) => Number(a.etat !== 'fait') - Number(b.etat !== 'fait'));
  const ecrireA = () => {
    const t = document.getElementById('dm-texte') as HTMLTextAreaElement | null;
    if (!t) return;
    t.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => t.focus({ preventScroll: true }), 350);
  };
  const etreAppele = async () => {
    setAppel('envoi');
    const ok = await ecrire('Appelez-moi plutôt, s’il vous plaît.');
    setAppel(ok ? 'fait' : '');
  };
  return (
    <div className="ed">
      <section className="ed-bandeau" aria-label="Qui vous accompagne">
        <div className="ed-bandeau-tete">
          <span className="ed-av" aria-hidden="true">{acc ? initiale(acc) : <I n="accueil" />}</span>
          <div>
            <b>{acc ? `${acc} vous accompagne` : majuscule(e.demande.etat_mot)}</b>
            {pp && <span className="ed-rdv"><I n="tel" /><span>Prochain point : {pp.mots}{pp.creneau ? `, ${pp.creneau}` : ''}</span></span>}
            {e.demande.pole_nom && <span className="ed-meta" style={{ display: 'block', marginTop: 2 }}>Pôle {e.demande.pole_nom.replace(/^p[ôo]le\s+/i, '')}</span>}
          </div>
        </div>
        {cestA && ouverte && <span className={`ed-cesta${/^À vous/.test(cestA) ? '' : ' nous'}`}><I n={/^À vous/.test(cestA) ? 'horloge' : 'coche'} />{cestA}</span>}
        {ouverte && (
          <div className="ed-ecrire">
            <button type="button" className="ed-btn" onClick={ecrireA}><I n="bulle" />{acc ? `Écrire à ${acc}` : 'Écrire à la maison'}</button>
            {appel === 'fait'
              ? <p className="ed-ok" role="status"><I n="coche" /><span>C’est noté : {acc ?? 'la maison'} vous appelle.</span></p>
              : <button type="button" className="ed-btn contour" disabled={appel === 'envoi'} onClick={etreAppele}><I n="tel" />Je préfère qu’on m’appelle</button>}
          </div>)}
      </section>

      <GuidePrincipal b={principal} actions={actions} accompagnant={acc} lectureSeule={!ouverte} />
      <AutresDemarches besoins={autres} actions={actions} accompagnant={acc} lectureSeule={!ouverte} />

      {!sante && <SectionAnnonces demande={demande} demarches={toutes} annonces={e.annonces ?? []} mineur={mineur} recharger={charger} />}

      {!!accomp.length && (
        <section className="ed-sec" aria-labelledby="ed-accomp">
          <h2 className="ed-h" id="ed-accomp">{ZONES.famille_accompagnement}</h2>
          <div className="ed-accomp"><ul>
            {accomp.map((a) => (
              <li key={a.id} className={a.etat}>
                <I n={a.etat === 'fait' ? 'coche' : ICONE_ACC[a.type] ?? 'horloge'} />
                <div><b>{majuscule(a.libelle)}</b><small>{a.etat === 'fait' ? `${a.type === 'expliquer' || a.type === 'orienter' ? 'Envoyé' : 'Fait'} ${a.mots}` : majuscule(a.mots)}</small>
                  {/* demandes_defauts : « Envoyé » porte ce qui a été envoyé (guide, fiche, service) : on l'ouvre ici */}
                  {a.objet && <OuvrirObjet sb={sb} objet={a.objet} mot={a.objet.type === 'guide' ? 'Ouvrir le guide' : a.objet.type === 'fiche' ? 'Ouvrir la fiche' : 'Voir l’adresse'} />}</div>
              </li>))}
          </ul></div>
        </section>)}

      {e.bilan && <Avis demande={demande} bilan={e.bilan} recharger={charger} />}
    </div>
  );
}
