'use client';
// En-tête de la fiche (maquettes 01, 02) : qui, quoi, les 3 états et « C'est à qui », puis le bloc « Elle doit / Nous devons /
// Prochaine chose » avec UN seul gros bouton. Tout vient de la base (fiche.prochaine) : l'écran ne fait que l'afficher.
import { telHref, telLisible } from '@/lib/telephone';
import { useEffect, useId, useRef, useState } from 'react';
import type { CestA, FicheDemande } from '@/lib/bo/types';
import { TYPES } from '@/lib/bo/couleurs';
import Avatar from '@/components/bo/commun/Avatar';
import Avancement from '@/components/bo/commun/Avancement';
import Icone from '@/components/bo/commun/Icone';
import { PastilleAlerte } from '@/components/bo/commun/Pastilles';
import { ARTICLE_TYPE, ICONE_BOUTON, deP, ditEquipe, jourMots, phraseElleDoit } from './outils';

export type ActionMenu = { cle: string; mot: string; icone: string; aide?: string; faire: () => void; danger?: boolean };

const ICONE_CEST: Record<CestA, string> = { nous: 'accueil', famille: 'moi', pole: 'pole', organisme: 'lien-ext' };

/** « Reçue — Suivie par Kady — Réglée » : les 3 états, l'état présent mis en avant. */
export function Etapes3({ f }: { f: FicheDemande }) {
  const p = f.prochaine;
  const fin = p.etat === 'terminee' ? p.etat_mot : 'Réglée';
  const suivie = p.etat === 'suivie' ? p.etat_mot : p.suivie_par?.prenom ? `Suivie par ${p.suivie_par.prenom}` : 'Suivie';
  const pas = [
    { cle: 'recue', mot: 'Reçue' },
    { cle: 'suivie', mot: suivie },
    { cle: 'terminee', mot: fin },
  ];
  return (
    <ol className="fd-etapes3" aria-label={`État : ${p.etat_mot}`}>
      {pas.map((x, i) => (
        <li key={x.cle} className={x.cle === p.etat ? 'on' : ''} aria-current={x.cle === p.etat ? 'step' : undefined}>
          {i > 0 && <i aria-hidden="true" />}
          {x.cle === p.etat && x.cle === 'suivie' && p.suivie_par
            ? <b><Avatar cle={p.suivie_par.id} prenom={p.suivie_par.prenom} taille="xs" />{x.mot}</b>
            : x.cle === p.etat ? <b>{x.cle === 'terminee' && /^ferm/i.test(x.mot) ? <Icone n="cadenas" /> : x.cle === 'terminee' ? <Icone n="coche" /> : null}{x.mot}</b> : <span>{x.mot}</span>}
        </li>
      ))}
    </ol>
  );
}

export function CestA({ f, court }: { f: FicheDemande; court?: boolean }) {
  const p = f.prochaine;
  if (!p.c_est_a) return null;
  const debut = p.c_est_a === 'organisme' ? 'On attend :' : 'C’est à :';
  const mot = court && p.c_est_a === 'nous' ? 'nous' : p.c_est_a_mot ?? '';
  return <span className={`fd-cest c-${p.c_est_a}`}><Icone n={ICONE_CEST[p.c_est_a]} /><span>{debut}</span>{mot}</span>;
}

/** Les pastilles d'usage (toujours une icône et un mot). */
export function Pastilles({ f }: { f: FicheDemande }) {
  const d = f.demande, p = f.pastilles;
  return (
    <ul className="fd-pastilles">
      {(d.urgente && !d.deuil) && <li><PastilleAlerte mot="Urgent" forte /></li>}
      {d.sante && <li><span className="fd-etq clair"><Icone n="cadenas" />Confidentiel : santé, pôle Solidarité seulement</span></li>}
      {p.prefere_appel && <li><span className="fd-etq mil"><Icone n="tel" />Préfère un appel{d.creneau_prefere ? `, ${d.creneau_prefere}` : ''}</span></li>}
      {p.coche_elle_meme && <li><span className="fd-etq riz"><Icone n="coche" />Coche ses étapes dans son espace</span></li>}
      {p.partage_poles && <li><span className="fd-etq riz"><Icone n="coche" />Partage avec les pôles accepté</span></li>}
    </ul>
  );
}

/** Menu « Autre chose » (ordinateur) : une liste déroulante discrète sous le gros bouton. */
export function MenuAutre({ actions }: { actions: ActionMenu[] }) {
  const [ouvert, setOuvert] = useState(false);
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const clic = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOuvert(false); };
    const clavier = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOuvert(false); (ref.current?.querySelector('button') as HTMLElement | null)?.focus(); } };
    document.addEventListener('mousedown', clic); document.addEventListener('keydown', clavier);
    return () => { document.removeEventListener('mousedown', clic); document.removeEventListener('keydown', clavier); };
  }, [ouvert]);
  if (!actions.length) return null;
  return (
    <div className="fd-autre" ref={ref}>
      <button type="button" className="fd-autre-bouton" aria-expanded={ouvert} aria-controls={id} onClick={() => setOuvert((o) => !o)}>
        Autre chose<Icone n="bas" className="chev" />
      </button>
      {ouvert && (
        <ul id={id} className="fd-autre-liste">
          {actions.map((a) => (
            <li key={a.cle}>
              <button type="button" className={a.danger ? 'riz' : ''} onClick={() => { setOuvert(false); a.faire(); }}>
                <Icone n={a.icone} /><span>{a.mot}{a.aide && <small>{a.aide}</small>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** « Mariage : la cérémonie coutumière du mardi 9 novembre 2027, en France » (le motif, puis ce qu'elle a écrit, en une ligne). */
export function motifLong(f: FicheDemande) {
  const m = f.demande.motif;
  const dit = f.dit ? ditEquipe(f.dit.split(/(?<=\.)\s/)[0], '§').replace(/^§ nous a écrit pour /, '').replace(/\.$/, '') : '';
  return dit && dit !== 'son demande' && !dit.toLowerCase().includes(m.toLowerCase()) ? `${m} : ${dit}` : m;
}

export function nousDevons(f: FicheDemande): { premier?: string; suite?: string } {
  // demandes_defauts : ce qui part avec un message programmé (la nuit) n'est plus « à faire » : on ne le redemande pas
  const programmees = new Set((f.programmes ?? []).flatMap((p) => p.objets.map((o) => o.accompagnement_id)).filter(Boolean));
  const taches = [...f.besoins.flatMap((b) => b.accompagnement), ...f.hors_besoin]
    .filter((a) => a.etat === 'a_faire' && a.type !== 'relais' && !programmees.has(a.id))
    .sort((a, b) => (a.echeance ?? '9999').localeCompare(b.echeance ?? '9999'));
  const rel = [...f.besoins.flatMap((b) => b.accompagnement), ...f.hors_besoin].find((a) => a.type === 'relais' && a.etat === 'a_faire');
  const mot = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const premier = taches[0]?.libelle;
  const second = taches[1]?.libelle ?? (rel ? `${mot(rel.libelle)}, avec le pôle ${rel.pole_relais_nom ?? rel.pole_relais}` : undefined);
  return { premier, suite: second ? mot(second) : undefined };
}

export default function EnTeteFiche({ f, tel, principal, actions, telephone, lienDossier, lectureSeule, prendre }: {
  f: FicheDemande; tel: string | null; principal: () => void; actions: ActionMenu[]; telephone: boolean; lienDossier?: string; lectureSeule: boolean;
  /** presidence_prendre : en lecture seule, « Je m'en occupe » quand la base le permet (la présidence) */
  prendre?: () => void;
}) {
  const p = f.prochaine, d = f.demande, prenom = f.personne.prenom || 'La famille';
  const elle = phraseElleDoit(f);
  const nd = nousDevons(f);
  const ed = p.elle_doit;
  const compte = { fait: ed.faites, en_cours: ed.en_cours, bloque: ed.bloquees, total: ed.total };
  const appel = (p.type === 'point_suivi' || p.type === 'urgence') && !!tel && p.regle !== 'terminee';
  const termine = p.etat === 'terminee';
  return (
    <>
      <header className="fd-tete">
        <Avatar cle={f.personne.profil_id ?? d.id} prenom={f.personne.prenom} taille={telephone ? 'l' : 'xl'} />
        <div className="fd-tete-qui">
          <h1>{prenom}{f.personne.pour && <span className="fd-pour">pour {f.personne.pour}</span>}</h1>
          <p className="fd-motif">{motifLong(f)}</p>
          <p className="bo-meta">{d.numero}, pôle {d.pole_nom}{telephone ? '.' : `, déposée le ${jourMots(d.created_at)}.`}
            {lienDossier && <> <a className="bo-lien" href={lienDossier}>Dossier {deP(prenom)}</a></>}</p>
          {!telephone && <Pastilles f={f} />}
        </div>
        <div className="fd-etat">
          {telephone
            ? <span className="fd-etq">{p.suivie_par && p.etat === 'suivie' && <Avatar cle={p.suivie_par.id} prenom={p.suivie_par.prenom} taille="xs" />}{p.etat_mot}</span>
            : <Etapes3 f={f} />}
          <CestA f={f} court={telephone} />
        </div>
        {telephone && <div className="fd-tete-tel"><Pastilles f={f} /></div>}
      </header>

      <section className={`fd-heros${termine ? ' termine' : ''}`} aria-labelledby="fd-prochaine-titre">
        <div className="fd-faits">
          <div className="fd-fait">
            <div className="lab">{prenom} doit{ed.total > 0 && !telephone && <Avancement compte={compte} />}</div>
            <div className="val">
              {elle && !termine ? <>{elle.morceaux.map((m, i) => (
                <span key={i}>{i > 0 && (i === elle.morceaux.length - 1 ? ' et ' : ', ')}{i === 0 ? m.texte : m.texte.charAt(0).toLowerCase() + m.texte.slice(1)}{m.bloque && <b className="lat-t"> (bloqué)</b>}</span>
              ))}.</> : ed.total ? `${ed.faites} faite${ed.faites > 1 ? 's' : ''} sur ${ed.total}.` : 'Rien à faire de son côté pour l’instant.'}
              {telephone && ed.total > 0 && <span className="bo-meta"> {ed.faites} faite{ed.faites > 1 ? 's' : ''} sur {ed.total}.</span>}
            </div>
          </div>
          <div className="fd-fait">
            <div className="lab">Nous devons</div>
            <div className="val">
              {nd.premier ? <><b>{nd.premier}</b>{nd.suite ? `, puis ${nd.suite}` : ''}.</> : termine ? 'Plus rien : la demande est terminée.' : 'Rien de prévu : planifiez le prochain appel.'}
              {p.nous_devons.en_retard > 0 && <span className="lat-t fort"> {p.nous_devons.en_retard} en retard.</span>}
              {p.nous_devons.proposees > 0 && <span className="bo-meta"> {p.nous_devons.proposees} proposée{p.nous_devons.proposees > 1 ? 's' : ''} à valider.</span>}
            </div>
          </div>
        </div>
        <div className="fd-prochaine">
          <div>
            <div className="lab">{termine ? 'La demande est terminée' : `Prochaine chose : ${ARTICLE_TYPE[p.type]}`}{p.en_retard_jours ? <> <PastilleAlerte mot={`En retard de ${p.en_retard_jours} j`} /></> : null}</div>
            <h2 id="fd-prochaine-titre">{p.titre}</h2>
            {p.raison && <p>{p.raison}</p>}
            {lectureSeule && <p className="fd-lecture"><Icone n="cadenas" />{prendre
              ? 'Lecture seule tant que vous ne la suivez pas. En la prenant, vous en devenez le référent : vous lisez les échanges avec la famille et vous pouvez la confier ensuite à un membre du pôle.'
              : 'Lecture seule : les échanges avec la famille sont lus seulement par le pôle qui suit.'}</p>}
          </div>
          {lectureSeule && prendre && !telephone && (
            <div className="cta">
              <button type="button" className="bo-btn fd-grand" onClick={prendre}><Icone n="moi" />Je m’en occupe</button>
            </div>
          )}
          {!lectureSeule && !telephone && (
            <div className="cta">
              <button type="button" className={`bo-btn fd-grand${termine ? ' contour' : ''}`} onClick={principal}>
                <Icone n={termine ? 'cible' : ICONE_BOUTON[p.type]} />{p.bouton}
              </button>
              {appel && <a className="bo-lien fd-tel" href={telHref(tel)}><Icone n="tel" />{telLisible(tel)}</a>}
              <MenuAutre actions={actions} />
            </div>
          )}
        </div>
        <p className="bo-sr">Type : {TYPES[p.type].mot}.</p>
      </section>
    </>
  );
}
