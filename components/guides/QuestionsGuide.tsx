'use client';
// Questions d'un guide, posées à la famille au moment de sa demande (et dans l'aperçu du back-office).
// Toutes facultatives. Puces à toucher pour les choix (avec « Je ne sais pas »), champs courts sinon (laisser vide suffit).
// Ce que la maison sait déjà (`connus`, clé « prerempli » de la question) n'est pas redemandé : « Nous savons déjà : … — Modifier ».
// Une question à condition (« si ») n'apparaît que si la réponse attendue a été donnée.
import { Fragment, useState, type ReactNode } from 'react';
import { JE_NE_SAIS_PAS, questionVisible, type Guide, type Question, type Valeurs } from './guides';
import './guides.css';
import Recherche, { typeDeSource, typePourLibelle } from '@/components/saisie/Recherche';
import DateSouple from '@/components/saisie/DateSouple';
import ChoixClasse from '@/components/saisie/ChoixClasse';
import PucesFamille from '@/components/saisie/PucesFamille';

const rempli = (x: string | string[] | undefined) => (Array.isArray(x) ? x.length > 0 : !!x?.trim());

/** Questions à montrer : condition « si » remplie, et valeur inconnue (ou « Modifier » touché). */
export function questionsAPoser(guide: Guide, valeurs: Valeurs, connus: Record<string, string> = {}, ouvertes: Set<string> = new Set()) {
  return guide.questions.filter((q) => questionVisible(q, valeurs) && !(q.prerempli && connus[q.prerempli] && !ouvertes.has(q.id) && !rempli(valeurs[q.id])));
}

/** Réponses connues à enregistrer avec la demande (la personne les a vues) : id de question → valeur, sauf si elle a modifié. */
export function reponsesConnues(guide: Guide | undefined, valeurs: Valeurs, connus: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of guide?.questions ?? []) {
    const v = q.prerempli ? connus[q.prerempli] : '';
    if (v && !rempli(valeurs[q.id]) && questionVisible(q, valeurs)) out[q.id] = v.slice(0, 500);
  }
  return out;
}

export default function QuestionsGuide({ guide, valeurs, changer, titre = 'Pour bien vous orienter', connus = {} }: {
  guide: Guide; valeurs: Valeurs; changer: (v: Valeurs) => void; titre?: string; connus?: Record<string, string>;
}) {
  const [ouvertes, setOuvertes] = useState<Set<string>>(new Set());
  if (!guide.questions.length && !guide.intro.trim()) return null;
  const aPoser = questionsAPoser(guide, valeurs, connus, ouvertes);
  const deja = guide.questions.filter((q) => questionVisible(q, valeurs) && q.prerempli && connus[q.prerempli] && !aPoser.includes(q));
  const n = aPoser.filter((q) => rempli(valeurs[q.id])).length;
  const modifier = (q: Question) => {
    const v = connus[q.prerempli ?? ''] ?? '';
    const options = q.type === 'oui_non' ? ['Oui', 'Non'] : q.options;
    // Choix : on ne coche que si la valeur connue est une des réponses possibles ; texte : la valeur est reprise telle quelle
    const depart = q.type === 'texte' || q.type === 'nombre' ? v : options.includes(v) ? [v] : [];
    setOuvertes((o) => new Set(o).add(q.id));
    changer({ ...valeurs, [q.id]: depart });
  };
  return (
    <section className="gd-questions" aria-labelledby={`gd-t-${guide.cle}`}>
      <div className="gd-q-tete">
        <h3 id={`gd-t-${guide.cle}`}>{titre}</h3>
        {guide.intro.trim() && <p>{guide.intro.trim()}</p>}
        {aPoser.length > 0 && <p className="gd-facultatif">Toutes les questions sont facultatives : répondez à ce que vous savez{n ? ` (${n} sur ${aPoser.length})` : ''}.</p>}
      </div>
      {deja.length > 0 && (
        <div className="gd-connus" role="group" aria-label="Ce que nous savons déjà">
          <p className="gd-connus-t">Nous savons déjà :</p>
          <ul>{deja.map((q) => (
            <li key={q.id}><span>{q.label.replace(/\s*\?$/, '')} : <b>{connus[q.prerempli!]}</b></span>
              <button type="button" className="lien" onClick={() => modifier(q)}>Modifier</button></li>))}</ul>
        </div>
      )}
      {aPoser.length > 0 && (
        <ol className="gd-q-liste">
          {aPoser.map((q, i) => (
            <li key={q.id}><UneQuestion q={q} num={i + 1} valeur={valeurs[q.id]} changer={(x) => changer({ ...valeurs, [q.id]: x })} /></li>
          ))}
        </ol>
      )}
    </section>
  );
}

function UneQuestion({ q, num, valeur, changer }: { q: Question; num: number; valeur: string | string[] | undefined; changer: (v: string | string[]) => void }) {
  const idq = `gd-q-${q.id}`;
  const entete: ReactNode = <><span className="gd-num" aria-hidden="true">{num}</span><span>{q.label}</span></>;
  if (q.type === 'texte' || q.type === 'nombre') {
    const v = typeof valeur === 'string' ? valeur : '';
    // Suggestions : attribut « source » posé en base (saisie_listes_v2.sql §5), sinon devinées d'après le libellé.
    // Rien n'est « noté » pour enrichir les listes : le texte d'une demande reste dans la demande.
    const src = q.type === 'texte' ? q.source : undefined;
    const date = src === 'date_future' || src === 'date_passee';
    const type = q.type === 'texte' && !date && src !== 'classe' ? typeDeSource(src) ?? typePourLibelle(q.label) : null;
    const sansNsp = v === JE_NE_SAIS_PAS ? '' : v;
    if (date || src === 'classe') return (
      <div className="gd-q" role="group" aria-labelledby={`${idq}-l`} aria-describedby={q.aide ? `${idq}-aide` : undefined}>
        <p className="gd-q-label" id={`${idq}-l`}>{entete}</p>
        {q.aide && <p className="gd-aide" id={`${idq}-aide`}>{q.aide}</p>}
        {date ? <DateSouple valeur={v} onChange={changer} sens={src === 'date_passee' ? 'passe' : 'futur'} label={q.label} />
          : <ChoixClasse valeur={sansNsp} onChange={changer} label={q.label} />}
      </div>
    );
    return (
      <div className="gd-q">
        <label className="gd-q-label" htmlFor={idq}>{entete}</label>
        {q.aide && <p className="gd-aide" id={`${idq}-aide`}>{q.aide}</p>}
        {type === 'membre_famille' && <PucesFamille titre="Touchez la personne si elle est déjà membre" onChoisir={(p) => changer(`${p.prenom ?? ''} ${p.nom ?? ''}`.trim())} />}
        <div className="gd-q-ligne">
          {type ? (
            <Recherche type={type} id={idq} valeur={sansNsp} onChange={changer} label={q.label} maxLength={200} />
          ) : (
          <input id={idq} className="input" value={sansNsp} maxLength={q.type === 'nombre' ? 12 : 200}
            inputMode={q.type === 'nombre' ? 'decimal' : undefined} aria-describedby={q.aide ? `${idq}-aide` : undefined}
            onChange={(e) => changer(q.type === 'nombre' ? e.target.value.replace(/[^\d.,\s]/g, '') : e.target.value)} />)}
        </div>
      </div>
    );
  }
  const multi = q.type === 'multi';
  const options = q.type === 'oui_non' ? ['Oui', 'Non'] : q.options;
  const choisis = Array.isArray(valeur) ? valeur : valeur ? [valeur] : [];
  const basculer = (o: string) => {
    if (o === JE_NE_SAIS_PAS) return changer(choisis.includes(o) ? [] : [o]);
    if (!multi) return changer(choisis.includes(o) ? [] : [o]);
    const sans = choisis.filter((x) => x !== JE_NE_SAIS_PAS);
    changer(sans.includes(o) ? sans.filter((x) => x !== o) : [...sans, o]);
  };
  return (
    <div className="gd-q" role="group" aria-labelledby={`${idq}-l`} aria-describedby={q.aide ? `${idq}-aide` : undefined}>
      <p className="gd-q-label" id={`${idq}-l`}>{entete}{multi && <em className="gd-plusieurs">plusieurs réponses possibles</em>}</p>
      {q.aide && <p className="gd-aide" id={`${idq}-aide`}>{q.aide}</p>}
      <div className="puces gd-puces">
        {[...options, JE_NE_SAIS_PAS].map((o) => (
          <Fragment key={o}>
            <button type="button" className={`puce-choix${o === JE_NE_SAIS_PAS ? ' gd-nsp' : ''}`} aria-pressed={choisis.includes(o)} onClick={() => basculer(o)}>{o}</button>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** Texte « markdown simple » (paragraphes, listes « - », **gras**) rendu sans HTML brut. */
export function TexteSimple({ texte, className }: { texte: string; className?: string }) {
  const blocs = texte.replace(/\r/g, '').split(/\n{2,}/).map((b) => b.split('\n').filter((l) => l.trim()));
  const gras = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((m, i) => (m.startsWith('**') && m.endsWith('**') ? <b key={i}>{m.slice(2, -2)}</b> : <Fragment key={i}>{m}</Fragment>));
  return (
    <div className={`gd-texte ${className ?? ''}`}>
      {blocs.filter((b) => b.length).map((lignes, i) => {
        const puces = lignes.every((l) => /^\s*[-*•]\s+/.test(l));
        if (puces) return <ul key={i}>{lignes.map((l, j) => <li key={j}>{gras(l.replace(/^\s*[-*•]\s+/, ''))}</li>)}</ul>;
        const titre = lignes.length === 1 && /^#{1,4}\s+/.test(lignes[0]);
        if (titre) return <p key={i} className="gd-texte-titre">{gras(lignes[0].replace(/^#{1,4}\s+/, ''))}</p>;
        return <p key={i}>{lignes.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{gras(l.replace(/^#{1,4}\s+/, ''))}</Fragment>)}</p>;
      })}
    </div>
  );
}
