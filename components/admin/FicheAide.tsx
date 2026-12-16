'use client';
// Fiche d'aide de l'équipe pour un motif de demande : l'essentiel à savoir, les questions à poser à l'appel
// (cases à cocher, gardées sur cet écran seulement), les documents, où orienter, les réponses types, la vigilance et les sources.
import { useState } from 'react';
import { TexteSimple } from '@/components/guides/QuestionsGuide';
import { dateLongue, ficheEstVide, type FicheEquipe } from '@/components/guides/guides';
import { copier, Ico, telNet } from './outils';
import '@/components/guides/guides.css';

export default function FicheAide({ fiche, motif, inserer, prenom }: {
  fiche: FicheEquipe; motif?: string; inserer?: (texte: string) => void; prenom?: string;
}) {
  const [coches, setCoches] = useState<Set<number>>(new Set());
  const [copie, setCopie] = useState<number | null>(null);
  if (ficheEstVide(fiche)) return <p className="muted">La fiche d’aide de ce motif n’est pas encore rédigée.</p>;
  const personnaliser = (t: string) => (prenom ? t.replace(/\{\s*pr[ée]nom\s*\}|\[\s*pr[ée]nom\s*\]/gi, prenom) : t);
  const basculer = (i: number) => setCoches((c) => { const n = new Set(c); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  return (
    <div className="gd-fiche">
      {motif && <p className="lab gd-fiche-motif">{motif}</p>}

      {fiche.a_savoir.trim() && (
        <section className="gd-bloc">
          <h3><Ico n="lampe" taille={24} /> À savoir</h3>
          <TexteSimple texte={fiche.a_savoir} />
        </section>
      )}

      {fiche.questions_a_poser.length > 0 && (
        <section className="gd-bloc">
          <h3><Ico n="tel" taille={24} /> Questions à poser à l’appel <span className="ad-compte">{coches.size}/{fiche.questions_a_poser.length}</span></h3>
          <ul className="gd-coches">
            {fiche.questions_a_poser.map((q, i) => (
              <li key={i}>
                <label className={coches.has(i) ? 'fait' : ''}>
                  <input type="checkbox" checked={coches.has(i)} onChange={() => basculer(i)} />
                  <span>{q}</span>
                </label>
              </li>
            ))}
          </ul>
          {coches.size > 0 && <button type="button" className="lien gd-lien" onClick={() => setCoches(new Set())}>Tout décocher</button>}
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
                    {o.tel && <a className="btn o sm" href={`tel:${telNet(o.tel)}`}><Ico n="tel" taille={22} /> {o.tel}</a>}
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
