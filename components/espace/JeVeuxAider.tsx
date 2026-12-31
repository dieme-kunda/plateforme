'use client';
// activites (30/12, demande du coordinateur) : « Je veux aider », dans Moi (#moi/aider) et dans « Aussi pour vous ».
// Quatre portes, chacune vers un chemin qui existe déjà, sauf la troisième, nouvelle :
//  1. (31/12) Un simple lien vers la rubrique « Allô Cousin » (les savoir-faire n'y sont plus), sinon « ce que j'apporte ».
//  2. Un coup de main ponctuel : accompagner une sortie, être bénévole (accueil, postes du forum : proposer_mon_aide, poste « benevole »).
//  3. Proposer d'intervenir : quoi, pour qui, quand, bénévole ou rémunéré, l'expérience en quelques lignes. Majeurs seulement.
//     La direction du pôle répond dans Ma journée (accepte ou décline avec un mot). Aucun papier, aucun casier demandé.
//     Acceptée : « intervenant du pôle X » (désignable sur ses activités), sans le drapeau général ni le back-office (R-A3).
//  4. Rejoindre un pôle : l'organigramme (« Rejoindre l'équipe », chemin existant).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { estMineurDate, messageErreur } from '@/components/famille/commun';
import { fmtDate } from '@/lib/donnees';
import { type Aller, Picto, type R, RUB } from './base';
import { TALENTS } from '@/lib/talents';

type Pole = { id: string; nom: string };
type Ma = { id: string; pole: string; quoi: string; statut: 'en_attente' | 'acceptee' | 'declinee'; mot: string | null; cree_le: string; decide_le: string | null };
const ETAT: Record<Ma['statut'], [string, string]> = { en_attente: ['att', 'En attente de réponse'], acceptee: ['ok', 'Acceptée : intervenant du pôle'], declinee: ['', 'Pas pour le moment'] };

function Porte({ n, t, d, f }: { n: string; t: string; d: string; f: () => void }) {
  return <li><button type="button" onClick={f}><Picto n={n} /><span><b>{t}</b><small>{d}</small></span><Picto n="chevron" className="chev" /></button></li>;
}

export function EcranAider({ p, aller }: { p: R; aller: Aller }) {
  const sb = useMemo(() => createClient(), []);
  const mineur = estMineurDate(p.date_naissance) || !p.date_naissance;
  const talents = RUB.some((r) => r.k === 'talents');
  const [ouvert, setOuvert] = useState<'benevole' | 'intervenir' | null>(null);
  const [poles, setPoles] = useState<Pole[]>([]);
  const [mes, setMes] = useState<Ma[]>([]);
  const [f, setF] = useState({ pole: '', quoi: '', public: '', quand: '', mode: '' as '' | 'benevole' | 'remunere', experience: '' });
  const [mot, setMot] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const charger = useCallback(() => {
    sb.rpc('mes_propositions_intervention').then(({ data, error }) => { if (!error) setMes((data as Ma[]) ?? []); }, () => {});
  }, [sb]);
  useEffect(() => {
    charger();
    sb.from('poles').select('id,nom').eq('actif', true).order('ordre').then(({ data }) => setPoles((data as Pole[]) ?? []));
  }, [sb, charger]);
  const maj = (k: keyof typeof f, v: string) => { setErr(''); setF((x) => ({ ...x, [k]: v })); };
  const proposer = async () => {
    setErr('');
    if (!f.pole) return setErr('Choisissez le pôle qui recevra votre proposition.');
    if (f.quoi.trim().length < 3) return setErr('Dites en quelques mots ce que vous proposez.');
    if (!f.public.trim()) return setErr('Indiquez pour qui (public, âge).');
    if (!f.quand.trim()) return setErr('Indiquez quand vous êtes disponible.');
    if (!f.mode) return setErr('Dites si vous intervenez bénévolement ou contre rémunération.');
    setEnvoi(true);
    const { error } = await sb.rpc('proposer_intervenir', { p_pole: f.pole, p_quoi: f.quoi, p_public: f.public, p_quand: f.quand, p_mode: f.mode, p_experience: f.experience || null });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    toast('Votre proposition est partie : la direction du pôle vous répond ici et dans la cloche.');
    setF({ pole: '', quoi: '', public: '', quand: '', mode: '', experience: '' }); setOuvert(null); charger();
  };
  const benevole = async () => {
    setErr(''); setEnvoi(true);
    const { error } = await sb.rpc('proposer_mon_aide', { p_pole: null, p_poste: 'benevole', p_mot: mot.trim() || null });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    toast('Merci ! Le secrétariat vous répond dans votre messagerie.'); setMot(''); setOuvert(null);
  };
  const retirer = async (id: string) => {
    const { error } = await sb.rpc('retirer_ma_proposition', { p_id: id });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('Proposition retirée.'); charger();
  };

  return (
    <div className="es-pile moi moi-ecran">
      <header className="moi-ecran-tete"><h2>Je veux aider</h2>
        <p>Choisissez ce qui vous ressemble. Rien n’est engagé tant que vous n’avez pas dit oui, et la maison ne vous demande aucun papier.</p></header>

      <ul className="moi-liste">
        {talents ? <Porte n="talents" t={TALENTS.titre} d="Proposer mon savoir-faire à la famille, dans la rubrique du menu" f={() => aller('talents')} />
          : <Porte n="famille" t="Un coup de main à un membre" d="Dites ce que vous savez faire, dans « Mes informations »" f={() => aller('fiche')} />}
        {/* R-A6 : accompagner une sortie et tenir un poste sont réservés aux adultes */}
        {!mineur && <Porte n="accompagner" t="Un coup de main ponctuel" d="Accompagner une sortie, accueillir la famille, tenir un poste au forum" f={() => { setErr(''); setOuvert(ouvert === 'benevole' ? null : 'benevole'); }} />}
        {!mineur && <Porte n="agenda" t="Proposer d’intervenir" d="Un atelier, un cours, une permanence : votre pôle vous répond" f={() => { setErr(''); setOuvert(ouvert === 'intervenir' ? null : 'intervenir'); }} />}
        <Porte n="organigramme" t="Rejoindre un pôle" d="L’organigramme montre les places à prendre : « Rejoindre l’équipe »" f={() => aller('organigramme')} />
      </ul>

      {ouvert === 'benevole' && !mineur && (
        <div className="panneau moi-texte">
          <p><b>Accompagner une sortie.</b> Votre profil (permis, voiture), puis vous vous positionnez sur une date.</p>
          <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => aller('accompagner')}>Accompagner des sorties</button>
          <p><b>Accueillir, tenir un poste au forum.</b> Le secrétariat vous propose une place, vous dites oui ou non.</p>
          <label className="champ"><span>Un mot (facultatif)</span>
            <input className="input" maxLength={500} value={mot} onChange={(e) => setMot(e.target.value)} placeholder="Ex. disponible le samedi, j’aime l’accueil" /></label>
          {err && <p className="erreur" role="alert">{err}</p>}
          <button type="button" className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={benevole}>{envoi ? 'Envoi…' : 'Je veux être bénévole'}</button>
        </div>)}

      {ouvert === 'intervenir' && !mineur && (
        <div className="panneau moi-texte">
          <p>Votre proposition arrive à la direction du pôle choisi. Elle vous répond, avec un mot. Acceptée, vous devenez intervenant du pôle : il peut vous confier une de ses activités, et l’appel se fait alors depuis votre espace.</p>
          <label className="champ"><span>Quel pôle ?</span>
            <select className="input" value={f.pole} onChange={(e) => maj('pole', e.target.value)}>
              <option value="">Choisir…</option>{poles.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}</select></label>
          <label className="champ"><span>Ce que vous proposez</span>
            <input className="input" maxLength={300} value={f.quoi} onChange={(e) => maj('quoi', e.target.value)} placeholder="Ex. un atelier de lecture à voix haute" /></label>
          <label className="champ"><span>Pour qui (public, âge)</span>
            <input className="input" maxLength={160} value={f.public} onChange={(e) => maj('public', e.target.value)} placeholder="Ex. enfants de 8 à 12 ans" /></label>
          <label className="champ"><span>Quand</span>
            <input className="input" maxLength={160} value={f.quand} onChange={(e) => maj('quand', e.target.value)} placeholder="Ex. le samedi matin, une fois par mois" /></label>
          <div className="puces" role="group" aria-label="Bénévole ou rémunéré">
            <button type="button" className="puce-choix" aria-pressed={f.mode === 'benevole'} onClick={() => maj('mode', 'benevole')}>Bénévole</button>
            <button type="button" className="puce-choix" aria-pressed={f.mode === 'remunere'} onClick={() => maj('mode', 'remunere')}>Rémunéré</button>
          </div>
          <label className="champ"><span>Votre expérience, en quelques lignes (facultatif)</span>
            <textarea className="input" rows={3} maxLength={600} value={f.experience} onChange={(e) => maj('experience', e.target.value)} placeholder="Ex. dix ans d’animation en bibliothèque" /></label>
          <small className="aide">Pas de numéro, d’adresse ni de document : la maison ne demande aucun papier. On vous répond dans l’application.</small>
          {err && <p className="erreur" role="alert">{err}</p>}
          <button type="button" className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={proposer}>{envoi ? 'Envoi…' : 'Envoyer ma proposition'}</button>
        </div>)}

      {mes.length > 0 && (
        <section aria-labelledby="moi-mes-prop"><p className="es-lab" id="moi-mes-prop">Mes propositions</p>
          <ul className="moi-liste">{mes.map((x) => (
            <li key={x.id}><div className="moi-ligne-action"><span><b>{x.quoi}</b>
              <small>Pôle {x.pole} · envoyée le {fmtDate(x.cree_le)}</small>
              <span><span className={`pastille ${ETAT[x.statut]?.[0] ?? ''}`} style={{ display: 'inline-block', width: 'auto' }}>{ETAT[x.statut]?.[1] ?? x.statut}</span></span>
              {x.mot && <small>« {x.mot} »</small>}</span>
              {x.statut === 'en_attente' && <button type="button" className="btn o sm" onClick={() => retirer(x.id)}>Retirer</button>}</div></li>))}
          </ul>
        </section>)}
    </div>
  );
}
