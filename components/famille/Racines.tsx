'use client';
/* « Mes racines » (décision du président, 30/12) : d'où je viens, d'où viennent mes parents. Facultatif.
   Pays de naissance, pays d'où vient le père, pays d'où vient la mère ; au Sénégal, un village ou une région (facultatif).
   Ce n'est pas la nationalité administrative : aucune pièce, aucun statut. Joola n'est pas un pays (le village le dit).
   Visibilité au choix : moi seul / ma famille (défaut) / les membres. Données : racines_lire, racines_enregistrer, racines_effacer.
   Le texte d'accord est À VALIDER PAR MAÎTRE AFULA avant la mise en ligne. */
import { useCallback, useEffect, useState } from 'react';
import ChoixPays from '@/components/saisie/ChoixPays';
import ChoixVillage from '@/components/ChoixVillage';
import { Tuiles, messageErreur, sbClient } from './commun';

type Lu = { vide?: boolean; modifiable?: boolean; ne_pays?: string | null; pere_pays?: string | null; mere_pays?: string | null;
  village_id?: number | null; village?: string | null; visibilite?: 'moi' | 'famille' | 'membres' | null } | null;

const VISIBILITE = [
  { v: 'moi', t: 'Moi seul' }, { v: 'famille', t: 'Ma famille' }, { v: 'membres', t: 'Les membres' },
];
const EN_TETE = ['Sénégal', 'France', 'Gambie', 'Guinée-Bissau'];
/** Texte d'accord : à valider par Maître Afula (avocate de la maison). */
export const TEXTE_ACCORD_RACINES = 'Ces informations sont facultatives. Je choisis qui les voit, et je peux les effacer à tout moment. Elles servent aussi, sans aucun nom, aux chiffres de la maison (« Les pays de la famille »). Elles ne disent rien de mes papiers ni de ma nationalité.';
/** Pour un enfant, c'est le parent qui coche (vérification RV-P43-01) : « En tant que parent, j'accepte… » ; aucune mention de pièces d'identité. */
export const texteAccordRacinesEnfant = (prenom?: string | null) =>
  `En tant que parent, j’accepte que ces informations sur ${prenom || 'mon enfant'} soient enregistrées. Elles sont facultatives : je choisis qui les voit, et je peux les effacer à tout moment. Elles servent aussi, sans aucun nom, aux chiffres de la maison (« Les pays de la famille »). Elles ne disent rien de sa nationalité.`;

export default function Racines({ personneId, prenom, sexe, moi, titre = true, mineur }: {
  /** null = moi */ personneId: string | null; prenom?: string | null; sexe?: string | null; moi?: boolean; titre?: boolean;
  /** vérification S4 : un mineur ne publie pas à tous les membres */ mineur?: boolean;
}) {
  // Vérification B2 : pour la fiche d'un proche, « moi seul » veut dire ceux qui tiennent sa fiche (sa famille proche qui la gère)
  const choixVoit = VISIBILITE.filter((x) => !(mineur && x.v === 'membres'))
    .map((x) => (x.v === 'moi' && !moi ? { v: 'moi', t: 'Ceux qui tiennent sa fiche' } : x));
  const sb = sbClient();
  const [lu, setLu] = useState<Lu>(null);
  const [charge, setCharge] = useState(false);
  const [edition, setEdition] = useState(false);
  const [f, setF] = useState({ ne: '', pere: '', mere: '', villageNom: '', village: null as number | null, visibilite: 'famille', accord: false });
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [envoi, setEnvoi] = useState(false);
  const qui = moi ? 'je' : (prenom || 'cette personne');
  const ne = moi ? 'Je suis né(e) au / en' : `${prenom || 'Cette personne'} est ${sexe === 'F' ? 'née' : sexe === 'M' ? 'né' : 'né(e)'} au / en`;
  const sonPere = moi ? 'Mon père vient de' : 'Son père vient de';
  const saMere = moi ? 'Ma mère vient de' : 'Sa mère vient de';

  const lire = useCallback(async () => {
    const { data, error } = await sb.rpc('racines_lire', { p_personne: personneId });
    setCharge(true);
    if (error) { if (!/does not exist|Could not find/i.test(error.message)) setErr(messageErreur(error)); setLu(null); return; }
    const d = data as Lu; setLu(d);
    if (d && !d.vide) setF((x) => ({ ...x, ne: d.ne_pays ?? '', pere: d.pere_pays ?? '', mere: d.mere_pays ?? '', villageNom: d.village ?? '', village: d.village_id ?? null, visibilite: d.visibilite ?? 'famille' }));
  }, [sb, personneId]);
  useEffect(() => { lire(); }, [lire]);

  if (!charge || !lu) return null;                 // rien à montrer (ou pas le droit de voir)
  if (lu.vide && !lu.modifiable) return null;
  const senegal = [f.ne, f.pere, f.mere].includes('Sénégal');

  const enregistrer = async () => {
    setErr(''); setOk('');
    if (!f.accord) return setErr('Cochez d’abord la case d’accord.');
    setEnvoi(true);
    const { error } = await sb.rpc('racines_enregistrer', { p_personne: personneId, p_ne_pays: f.ne || null, p_pere_pays: f.pere || null, p_mere_pays: f.mere || null,
      p_village_id: senegal ? f.village : null, p_visibilite: f.visibilite, p_consentement: true });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setEdition(false); setOk('C’est noté.'); lire();
  };
  const effacer = async () => {
    if (!window.confirm('Effacer ces informations ? Elles disparaissent tout de suite.')) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('racines_effacer', { p_personne: personneId });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setF({ ne: '', pere: '', mere: '', villageNom: '', village: null, visibilite: 'famille', accord: false }); setEdition(false); setOk('C’est effacé.'); lire();
  };

  const lignes = [[ne, lu.ne_pays], [sonPere, lu.pere_pays], [saMere, lu.mere_pays], ['Village ou région', lu.village]].filter(([, v]) => v) as [string, string][];
  return (
    <section className="fa-racines" aria-label={moi ? 'Mes racines' : `Les racines de ${prenom || 'cette personne'}`}>
      {titre && <h3 className="pr-h3">{moi ? 'Mes racines' : 'Ses racines'} <small className="muted">(facultatif)</small></h3>}
      {!edition && (<>
        {lignes.length > 0
          ? <dl className="pr-faits">{lignes.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          : <p className="small" style={{ margin: 0 }}>{moi ? 'D’où venez-vous, d’où viennent vos parents ? Le pays suffit.' : `D’où vient ${qui}, d’où viennent ses parents ? Le pays suffit.`}</p>}
        {lu.modifiable && lu.visibilite && <p className="small" style={{ margin: 0 }}>Visible de : {(choixVoit.find((x) => x.v === lu.visibilite) ?? VISIBILITE.find((x) => x.v === lu.visibilite))?.t.toLowerCase()}.</p>}
        {lu.modifiable && <div className="fa-boutons">
          <button type="button" className="btn o sm" onClick={() => { setOk(''); setEdition(true); }}>{lignes.length ? 'Modifier' : 'Renseigner'}</button>
          {lignes.length > 0 && <button type="button" className="lien" disabled={envoi} onClick={effacer}>Effacer</button>}
        </div>}
      </>)}
      {edition && (
        <div className="fa-racines-form">
          <p className="small" style={{ margin: 0 }}>Le pays, pas les papiers. Joola n’est pas un pays : le village se précise en dessous.</p>
          <div className="champ"><span>{ne}</span><ChoixPays valeur={f.ne} onChange={(v) => setF({ ...f, ne: v })} label={ne} enTete={EN_TETE} /></div>
          <div className="champ"><span>{sonPere}</span><ChoixPays valeur={f.pere} onChange={(v) => setF({ ...f, pere: v })} label={sonPere} enTete={EN_TETE} /></div>
          <div className="champ"><span>{saMere}</span><ChoixPays valeur={f.mere} onChange={(v) => setF({ ...f, mere: v })} label={saMere} enTete={EN_TETE} /></div>
          {senegal && <ChoixVillage valeur={f.villageNom} label="Au Sénégal : le village ou la région (facultatif)" onChange={(nom, id) => setF({ ...f, villageNom: nom, village: id })} />}
          <div className="champ"><span>Qui voit ces informations ?</span>
            <Tuiles petites label="Qui voit ces informations ?" valeur={f.visibilite} onChange={(v) => setF({ ...f, visibilite: v || f.visibilite })} options={choixVoit} /></div>
          <label className="coche"><input type="checkbox" checked={f.accord} onChange={(e) => setF({ ...f, accord: e.target.checked })} />
            <span>{!moi && mineur ? texteAccordRacinesEnfant(prenom) : <>{moi ? '' : `${prenom || 'Cette personne'} est d’accord. `}{TEXTE_ACCORD_RACINES}</>}</span></label>
          <div className="fa-boutons">
            <button type="button" className="btn sm" disabled={envoi} onClick={enregistrer}>{envoi ? 'Envoi…' : 'Enregistrer'}</button>
            <button type="button" className="lien" onClick={() => { setEdition(false); setErr(''); }}>Annuler</button>
          </div>
        </div>)}
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </section>
  );
}
