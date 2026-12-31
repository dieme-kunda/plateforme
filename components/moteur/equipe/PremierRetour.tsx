'use client';
// Le premier retour (§ 2.3) : au plus 3 questions de la fiche, cochées, qui partent en cartes à boutons avec le premier message.
// Le premier vrai message fait passer l'aide à « En cours » et tient la promesse. « Bien reçu » ne la tient pas (la famille le lit,
// l'escalade continue).
import { useMemo, useState } from 'react';
import { accuserReception, envoyerPremierRetour, phraseErreur } from '@/lib/moteur/api';
import { cartesPremierRetour } from '@/lib/moteur/affichage';
import { remplir, champsDe, dateMots, aujourdhuiParis, jourOuvre } from '@/lib/moteur/composer';
import type { Aide, FicheEquipe } from '@/lib/moteur/types';
import TexteSur from '../TexteSur';
import { MentionRelecture } from './commun';
import type { CtxMoteur } from './FicheMoteur';

export default function PremierRetour({ ctx, aide, fiche }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe }) {
  const { cartes, grises, max } = cartesPremierRetour(fiche);
  const [cochees, setCochees] = useState<string[]>(() => cartes.slice(0, max).map((c) => c.id));
  const [le, setLe] = useState('');
  const jour = le ? dateMots(jourOuvre(le)) : '';
  const [heure, setHeure] = useState('');
  const [libre, setLibre] = useState<Record<string, string>>({});
  // Sans bloc « premier contact » dans la fiche : l'accompagnante écrit son premier message elle-même
  const [ecrit, setEcrit] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const blocFiche = (fiche.blocs ?? []).find((b) => b.famille === 'premier_contact' && !b.attente_relecture);
  const bloc = blocFiche ? { ...blocFiche, texte: (ctx.e.nuit && blocFiche.texte_nuit) || blocFiche.texte } : undefined;
  const valeurs = { ...ctx.valeurs(aide), jour, heure, ...libre };
  // Les champs « à compléter » qui annoncent les questions : un toucher suffit, elles sont juste en dessous
  for (const c of champsDe(bloc?.texte)) if (c.startsWith('?') && /question/i.test(c) && !libre[c]) valeurs[c] = cochees.length ? 'elles sont juste en dessous, un toucher suffit' : '';
  const r = useMemo(() => remplir(bloc?.texte ?? '', valeurs), [bloc?.texte, JSON.stringify(valeurs)]); // eslint-disable-line react-hooks/exhaustive-deps
  const texte = bloc ? `${r.texte}\n\n${ctx.signature}` : ecrit.trim() ? `Bonjour ${ctx.prenom},\n\n${ecrit.trim()}\n\n${ctx.signature}` : '';
  const envoyer = async () => {
    setErr('');
    if (!bloc && !ecrit.trim()) { setErr('Écrivez votre premier message.'); return; }
    if (!le) { setErr('Dites quand vous appelez : le jour est obligatoire (c’est la prochaine étape).'); return; }
    if (bloc && r.manquants.length) { setErr(`Il reste à compléter : ${r.manquants.map((m) => m.replace(/^\?/, '')).join(', ')}.`); return; }
    setEnvoi(true);
    const x = await envoyerPremierRetour(ctx.sb, aide.id, cochees, texte, { action: `vous appeler${heure ? ` vers ${heure}` : ''}`, qui: 'nous', le: jourOuvre(le) });
    setEnvoi(false);
    if (x.error) { setErr(phraseErreur(x.error)); return; }
    ctx.fait(x.data?.differe ? 'Votre réponse partira à 8 h, avec les questions.' : `Envoyé à ${ctx.prenom}. La demande passe à « En cours ».`);
  };
  const bienRecu = async () => {
    const x = await accuserReception(ctx.sb, ctx.e.demande.id);
    if (x.error) { setErr(phraseErreur(x.error)); return; }
    ctx.fait(`${ctx.prenom} lit « Bien reçu ». Ce n’est pas encore une réponse : l’appel reste à faire.`);
  };
  return (
    <div className="mt" data-premier-retour>
      <p className="mt-sous" style={{ margin: 0 }}>Cochez les questions (trois au plus) : elles partent avec votre message, en boutons. Les autres se posent à l’appel.</p>
      <div>
        {cartes.map((c) => {
          const on = cochees.includes(c.id);
          return (
            <label key={c.id} className="mt-coche" data-carte-pr={c.id}>
              <input type="checkbox" checked={on} disabled={!on && cochees.length >= max} onChange={(e) => setCochees((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} />
              <span><b>{c.texte}</b>{c.sert && <span className="txt">À quoi ça sert : {c.sert}</span>}</span>
            </label>);
        })}
        {grises.map((c) => <div key={c.id} className="mt-coche gris" data-relecture-carte={c.id}><input type="checkbox" disabled aria-label="Indisponible" /><span><b>{c.texte}</b><MentionRelecture /></span></div>)}
      </div>
      <>
        <div className="mt-rangee">
          <label className="mt-lab" style={{ display: 'grid', gap: 4 }}>Je vous appelle le<input className="mt-champ" type="date" min={aujourdhuiParis()} value={le} data-jour-appel onChange={(e) => setLe(e.target.value)} /></label>
          <label className="mt-lab" style={{ display: 'grid', gap: 4 }}>vers (heure)<input className="mt-champ" value={heure} placeholder="18 h" onChange={(e) => setHeure(e.target.value)} /></label>
        </div>
        {!bloc && <label className="mt-lab" style={{ display: 'grid', gap: 4 }}>Votre premier message<textarea className="mt-champ" rows={4} maxLength={3000} value={ecrit} data-premier-message onChange={(e) => setEcrit(e.target.value)} /></label>}
        {bloc && r.manquants.filter((m) => m.startsWith('?') && !/question/i.test(m)).map((m) => (
          <label key={m} className="mt-lab" style={{ display: 'grid', gap: 4 }}>{m.slice(1)}<input className="mt-champ" value={libre[m] ?? ''} onChange={(e) => setLibre((l) => ({ ...l, [m]: e.target.value }))} /></label>))}
        {texte && <div><p className="mt-lab">Tel que {ctx.prenom} le lira</p><div className="mt-lecture" data-apercu-message><TexteSur texte={texte} /></div></div>}
      </>
      <div className="mt-rangee">
        <button type="button" className="btn" disabled={envoi} onClick={envoyer}>Envoyer à {ctx.prenom}</button>
        {ctx.e.niveau !== 'relais' && <button type="button" className="btn o" onClick={bienRecu}>Seulement « Bien reçu »</button>}
      </div>
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
