'use client';
// Fiche d'aide de l'équipe pour un motif de demande : l'essentiel à savoir, les questions à poser à l'appel
// (cases à cocher, gardées sur cet écran seulement), les documents, où orienter, les réponses types, la vigilance et les sources.
import { useState } from 'react';
import { TexteSimple } from '@/components/guides/QuestionsGuide';
import { dateLongue, dejaRepondues, ficheEstVide, type Connu, type FicheEquipe } from '@/components/guides/guides';
import { copier, Ico, telNet, telVu } from './outils';
import '@/components/guides/guides.css';

/** `dossier` : bouton « Dossier de [prénom] » (ouvre le dossier de la personne) ; `pour` : prénom du proche quand la demande est faite pour lui. */
export default function FicheAide({ fiche, motif, inserer, prenom, connus = [], dossier, pour }: {
  fiche: FicheEquipe; motif?: string; inserer?: (texte: string) => void; prenom?: string; connus?: Connu[];
  dossier?: { libelle: string; ouvrir: () => void }; pour?: string;
}) {
  const [coches, setCoches] = useState<Set<number>>(new Set());
  const [copie, setCopie] = useState<number | null>(null);
  const tete = (dossier || pour) ? (
    <div className="ad-do-pour">
      {pour && <span className="pastille grande">Pour : {pour}</span>}
      {dossier && <button type="button" className="btn o sm" onClick={dossier.ouvrir}><Ico n="dossier" taille={22} /> {dossier.libelle}</button>}
    </div>) : null;
  if (ficheEstVide(fiche)) return <>{tete}<p className="muted">La fiche d’aide de ce motif n’est pas encore rédigée.</p></>;
  const personnaliser = (t: string) => (prenom ? t.replace(/\{\s*pr[ée]nom\s*\}|\[\s*pr[ée]nom\s*\]/gi, prenom) : t);
  // Ce que la famille a déjà dit (formulaire, fiche) : on ne le redemande pas, on le vérifie seulement si besoin
  const deja = dejaRepondues(fiche.questions_a_poser, connus);
  const aPoser = fiche.questions_a_poser.map((q, i) => [q, i] as const).filter(([, i]) => !deja.has(i));
  const basculer = (i: number) => setCoches((c) => { const n = new Set(c); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  return (
    <div className="gd-fiche">
      {tete}
      {motif && <p className="lab gd-fiche-motif">{motif}</p>}

      {fiche.a_savoir.trim() && (
        <section className="gd-bloc">
          <h3><Ico n="lampe" taille={24} /> À savoir</h3>
          <TexteSimple texte={fiche.a_savoir} />
        </section>
      )}

      {fiche.questions_a_poser.length > 0 && (
        <section className="gd-bloc">
          <h3><Ico n="tel" taille={24} /> Questions à poser à l’appel <span className="ad-compte">{[...coches].filter((i) => !deja.has(i)).length}/{aPoser.length}</span></h3>
          {!aPoser.length && <p className="muted" style={{ margin: 0 }}>La famille a déjà tout dit dans sa demande : appelez surtout pour confirmer et rassurer.</p>}
          <ul className="gd-coches">
            {aPoser.map(([q, i]) => (
              <li key={i}>
                <label className={coches.has(i) ? 'fait' : ''}>
                  <input type="checkbox" checked={coches.has(i)} onChange={() => basculer(i)} />
                  <span>{q}</span>
                </label>
              </li>
            ))}
          </ul>
          {coches.size > 0 && <button type="button" className="lien gd-lien" onClick={() => setCoches(new Set())}>Tout décocher</button>}
          {/* Ce que la famille a déjà donné (questions du guide, profil, foyer, pour qui, recherche d'emploi) : masqué, replié */}
          {deja.size > 0 && (
            <details className="gd-deja-repli">
              <summary className="lab">Déjà dit par la famille ({deja.size}) : à ne pas redemander</summary>
              <ul className="gd-coches gd-deja">
                {fiche.questions_a_poser.map((q, i) => deja.has(i) && (
                  <li key={i}><label className="fait"><input type="checkbox" checked readOnly /><span>{q}<small>{deja.get(i)}</small></span></label></li>))}
              </ul>
            </details>)}
        </section>
      )}

      {fiche.documents.length > 0 && (
        <section className="gd-bloc">
          <h3><Ico n="piece" taille={24} /> Documents à réunir</h3>
          <ul className="gd-docs">{fiche.documents.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </section>
      )}

      {fiche.orientations.length > 0 && (
        <section className="gd-bloc">
          <h3><Ico n="suite" taille={24} /> Où orienter</h3>
          <ul className="gd-orient">
            {fiche.orientations.map((o, i) => (
              <li key={i}>
                <b>{o.nom || o.url}</b>
                {o.quand && <span>{o.quand}</span>}
                {(o.url || o.tel) && (
                  <div className="gd-orient-actions">
                    {o.url && <a className="btn o sm" href={/^https?:\/\//.test(o.url) ? o.url : `https://${o.url}`} target="_blank" rel="noopener noreferrer"><Ico n="recherche" taille={22} /> Ouvrir le site</a>}
                    {o.tel && <a className="btn o sm" href={`tel:${telNet(o.tel)}`}><Ico n="tel" taille={22} /> {telVu(o.tel)}</a>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {fiche.reponses_types.length > 0 && (
        <section className="gd-bloc">
          <h3><Ico n="message" taille={24} /> Réponses types</h3>
          <p className="small">{inserer ? 'Le texte va dans la zone de message à la famille : relisez-le et adaptez-le avant d’envoyer.' : 'Textes prêts à adapter.'}</p>
          <ul className="gd-rt">
            {fiche.reponses_types.map((r, i) => (
              <li key={i}>
                {r.titre && <b>{r.titre}</b>}
                <p>{personnaliser(r.texte)}</p>
                <div className="gd-orient-actions">
                  {inserer && <button type="button" className="btn sm" onClick={() => inserer(personnaliser(r.texte))}>Mettre dans le message</button>}
                  <button type="button" className="btn o sm" onClick={async () => { if (await copier(personnaliser(r.texte))) { setCopie(i); setTimeout(() => setCopie(null), 2000); } }}>{copie === i ? 'Copié' : 'Copier'}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {fiche.vigilance.trim() && (
        <section className="gd-bloc gd-vigilance">
          <h3><Ico n="alerte" taille={24} /> Points de vigilance</h3>
          <TexteSimple texte={fiche.vigilance} />
        </section>
      )}

      {fiche.sources.length > 0 && (
        <section className="gd-bloc">
          <h3><Ico n="journal" taille={24} /> Sources</h3>
          <ul className="gd-sources">
            {fiche.sources.map((s, i) => (
              <li key={i}>
                {s.url ? <a href={/^https?:\/\//.test(s.url) ? s.url : `https://${s.url}`} target="_blank" rel="noopener noreferrer">{s.titre || s.url}</a> : <span>{s.titre}</span>}
                {s.consulte_le && <span className="small">· consulté le {dateLongue(s.consulte_le)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(fiche.mis_a_jour_le || fiche.verifie_par) && (
        <p className="small gd-maj">{fiche.mis_a_jour_le ? `Mise à jour le ${dateLongue(fiche.mis_a_jour_le)}` : ''}{fiche.mis_a_jour_le && fiche.verifie_par ? ' · ' : ''}{fiche.verifie_par ? `Vérifiée par ${fiche.verifie_par}` : ''}</p>
      )}
    </div>
  );
}
