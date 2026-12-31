// La fiche de route, en lecture (§ 4) : les étapes de l'aide avec la preuve attendue, puis les actions vers les services extérieurs
// avec leurs liens officiels et leur date de vérification. Une action en attente de relecture de l'avocate est grisée.
import TexteSur from '../TexteSur';
import { MentionRelecture } from './commun';
import { dateMots } from '@/lib/moteur/composer';
import type { Aide, FicheEquipe } from '@/lib/moteur/types';

const PREUVES: Record<string, string> = {
  depot: 'le dépôt', message: 'un message de l’équipe', compte_rendu: 'le compte rendu d’un appel', appel_joint: 'un appel où la personne est jointe',
  dossier: 'les papiers qui comptent', piece: 'un papier joint par l’équipe', reponse_oui: 'un « Oui » de la famille', cloture: 'la fin de l’aide',
};
const preuve = (p: string) => (p.startsWith('ligne:') ? 'un papier du dossier reçu' : PREUVES[p] ?? p);

export default function FicheDeRoute({ aide, fiche }: { aide: Aide; fiche: FicheEquipe }) {
  const variante = fiche.variantes?.find((v) => v.id === aide.variante) ?? fiche.variantes?.[0];
  const fait = new Map((aide.segments ?? []).map((s) => [s.id, s.fait] as const));
  return (
    <div className="mt" data-fiche-route={fiche.cle}>
      {!!fiche.notes_equipe?.length && <div className="mt-lecture">{fiche.notes_equipe.map((n, i) => <TexteSur key={i} texte={n} />)}</div>}
      {variante && aide.pct != null && (
        <div style={{ display: 'grid', gap: 6 }}>
          <p className="mt-lab">Les étapes{variante.titre ? ` · ${variante.titre}` : ''}</p>
          <ol className="mt-etapes">
            {variante.etapes.filter((e) => e.palier != null).map((e) => (
              <li key={e.id} className={(fait.get(e.id) ?? 0) >= 1 ? 'fait' : ''}>
                <span className="p">{e.palier} %</span>
                <span><b>{e.nom}</b>{e.preuve?.length ? <span className="mt-sous"> · preuve : {e.preuve.map(preuve).join(' ou ')}</span> : null}</span>
              </li>))}
          </ol>
        </div>)}
      {!!fiche.actions?.length && <p className="mt-lab">Les actions vers les services</p>}
      {(fiche.actions ?? []).map((a) => {
        const gris = !!a.attente_relecture;
        return (
          <details key={a.id} className={`mt-action${gris ? ' gris' : ''}`} style={gris ? { opacity: .6 } : undefined} data-action={a.id}>
            <summary><span style={{ flex: 1 }}>{a.titre.charAt(0).toUpperCase() + a.titre.slice(1)}{a.precision_md ? <span className="mt-sous" style={{ fontWeight: 400 }}> · {a.precision_md}</span> : null}</span>{gris && <MentionRelecture />}</summary>
            <div>
              {(a.details ?? []).map((d, i) => <div key={i}>{d.rubrique && <p className="rub">{d.rubrique}</p>}<TexteSur texte={d.texte} /></div>)}
              {a.procuration?.attente_relecture && <p className="mt-alerte">Procuration : <MentionRelecture />{a.procuration.en_attendant ? `. En attendant : ${a.procuration.en_attendant}.` : ''}</p>}
              {a.verifie_le && <p className="mt-note">Liens vérifiés le {dateMots(a.verifie_le)}.</p>}
            </div>
          </details>);
      })}
    </div>
  );
}
