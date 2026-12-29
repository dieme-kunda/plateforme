'use client';
/**
 * Personnes à appeler pour un dossier : choisies dans l'annuaire commun ou ajoutées à la main. Chacune a un responsable
 * de l'appel et un état (à appeler, appelé, joint). Contacts visibles de l'accompagnant et de la direction du pôle ;
 * seuls les contacts utiles (pompes funèbres, rapatriement, assurance, salle, référent au pays) se transmettent à la famille.
 */
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur } from '@/lib/telephone';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Feuille, Ico, telNet, whatsapp, telVu } from '@/components/admin/outils';
import { ETATS_APPEL, libRole, ROLES_ANNUAIRE, ROLES_APPEL, TRANSMISSIBLES } from '@/lib/deuil';
import { msg, useLecture, type R } from './commun';

export default function Appels({ dossier, recharger }: { dossier: R; recharger: () => void }) {
  const sb = createClient();
  const appels = (dossier.appels as R[]) ?? [];
  const equipe = (dossier.equipe_solidarite as R[]) ?? [];
  const [ajout, setAjout] = useState<'' | 'annuaire' | 'main'>('');
  const maj = async (a: R, p: R, ok: string) => {
    const { error } = await sb.rpc('deuil_appel_maj', { p_appel: a.id, p });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast(ok); recharger();
  };
  const retirer = async (a: R) => {
    if (!(await confirmer({ question: `Retirer ${a.nom} de la liste ?`, oui: 'Retirer', danger: true }))) return;
    const { error } = await sb.rpc('deuil_appel_retirer', { p_appel: a.id });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  const joints = appels.filter((a) => a.etat === 'joint').length;
  return (
    <section className="panneau ad-pile" aria-labelledby="dl-appels-t">
      <h2 id="dl-appels-t" className="ad-h2"><Ico n="tel" /> Personnes à appeler <span className="ad-compte">{joints} jointe{joints > 1 ? 's' : ''} sur {appels.length}</span></h2>
      <p className="small">La famille directe, les oncles proches, les proches du village ; un référent (imam, ancien, personne de confiance) seulement si la famille le souhaite{dossier.dossier?.referent_souhaite === true ? ' : elle l’a demandé' : dossier.dossier?.referent_souhaite === false ? ' : elle ne l’a pas demandé' : ''}. On ne note jamais la religion de la famille.</p>
      {!appels.length ? <p className="muted">Personne dans la liste pour le moment.</p> : (
        <ul className="dl-appels">
          {appels.map((a) => (
            <li key={a.id} className={`dl-appel e-${a.etat}`}>
              <div className="dl-appel-qui">
                <b>{a.nom}</b>
                <span>{libRole(a.role)}{a.village_zone ? ` · ${a.village_zone}` : ''}{a.responsable ? ` · appel : ${a.responsable}` : ''}</span>
                {a.note && <span className="dl-appel-note">{a.note}</span>}
                {a.transmis_famille && <span className="etq ok"><Ico n="ok" taille={16} /> Transmis à la famille</span>}
              </div>
              <div className="dl-appel-actions">
                {a.telephone && <a className="btn o sm" href={`tel:${telNet(a.telephone)}`} aria-label={`Appeler ${a.nom} (${telVu(a.telephone)})`}><Ico n="tel" taille={20} /> {telVu(a.telephone)}</a>}
                {a.telephone && whatsapp(a.telephone) && <a className="btn o sm" href={whatsapp(a.telephone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp avec ${a.nom}`}><Ico n="whatsapp" taille={20} /></a>}
                <div className="puces" role="group" aria-label={`État de l’appel à ${a.nom}`}>
                  {ETATS_APPEL.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={a.etat === k} onClick={() => a.etat !== k && maj(a, { etat: k }, `${a.nom} : ${l.toLowerCase()}.`)}>{l}</button>)}
                </div>
                <details className="dl-plus">
                  <summary>Plus</summary>
                  <div className="dl-plus-corps">
                    <label className="champ"><span>Responsable de l’appel</span>
                      <select className="input" value={a.responsable_id ?? ''} onChange={(e) => maj(a, { responsable_id: e.target.value || null }, 'Responsable changé.')}>
                        <option value="">Personne</option>
                        {equipe.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
                      </select></label>
                    <NoteAppel a={a} maj={maj} />
                    {TRANSMISSIBLES.includes(a.role) && (
                      <button type="button" className="btn o sm" onClick={() => maj(a, { transmis_famille: !a.transmis_famille }, a.transmis_famille ? 'Le contact n’est plus visible de la famille.' : 'Contact transmis à la famille et au capitaine.')}>
                        {a.transmis_famille ? 'Ne plus montrer à la famille' : 'Transmettre à la famille'}</button>)}
                    <button type="button" className="lien danger" onClick={() => retirer(a)}>Retirer de la liste</button>
                  </div>
                </details>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="ad-barre">
        <button type="button" className="btn" onClick={() => setAjout('annuaire')}><Ico n="carnet" /> Choisir dans l’annuaire</button>
        <button type="button" className="btn o" onClick={() => setAjout('main')}><Ico n="plus" /> Ajouter quelqu’un</button>
      </div>
      <Feuille titre="Choisir dans l’annuaire" ouverte={ajout === 'annuaire'} fermer={() => setAjout('')} large>
        <ChoixAnnuaire dossier={dossier.id} dejaLa={appels.map((a) => a.nom)} fait={() => { setAjout(''); recharger(); }} />
      </Feuille>
      <Feuille titre="Ajouter une personne à appeler" ouverte={ajout === 'main'} fermer={() => setAjout('')}>
        <AjoutMain dossier={dossier.id} fait={() => { setAjout(''); recharger(); }} />
      </Feuille>
    </section>
  );
}

function NoteAppel({ a, maj }: { a: R; maj: (a: R, p: R, ok: string) => void }) {
  const [t, setT] = useState(a.note ?? '');
  return (
    <form className="dl-note-appel" onSubmit={(e) => { e.preventDefault(); maj(a, { note: t }, 'Note enregistrée.'); }}>
      <label className="champ"><span>Note (ce qui a été dit)</span><input className="input" value={t} maxLength={300} onChange={(e) => setT(e.target.value)} /></label>
      <button className="btn o sm" disabled={t === (a.note ?? '')}>Enregistrer</button>
    </form>
  );
}

function ChoixAnnuaire({ dossier, dejaLa, fait }: { dossier: string; dejaLa: string[]; fait: () => void }) {
  const sb = createClient();
  const [q, setQ] = useState('');
  const { data, err, indispo } = useLecture<R[]>('annuaire_deuil', { p_q: null, p_role: null });
  const t = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const liste = ((data ?? []) as R[]).filter((a) => !a.a_pourvoir && (!t || `${a.nom} ${a.village_zone ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(t)));
  const prendre = async (a: R) => {
    const { error } = await sb.rpc('deuil_appel_ajouter', { p_dossier: dossier, p_annuaire: a.id, p: {} });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast(`${a.nom} ajouté à la liste.`); fait();
  };
  if (indispo) return <p className="muted">L’annuaire arrive avec la mise à jour de la base.</p>;
  return (
    <div className="ad-pile">
      <label className="champ"><span>Chercher un nom, un village</span><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {err && <p className="erreur" role="alert">{err}</p>}
      <ul className="dl-annuaire-choix">
        {liste.map((a) => (
          <li key={a.id}>
            <div><b>{a.nom}</b><span>{libRole(a.role, ROLES_ANNUAIRE)}{a.village_zone ? ` · ${a.village_zone}` : ''}{a.demo ? ' · exemple' : ''}{a.accepte_deuils ? '' : ' · n’a pas encore dit oui aux deuils'}</span></div>
            <button type="button" className="btn o sm" disabled={dejaLa.includes(a.nom)} onClick={() => prendre(a)}>{dejaLa.includes(a.nom) ? 'Déjà dans la liste' : 'Ajouter'}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AjoutMain({ dossier, fait }: { dossier: string; fait: () => void }) {
  const sb = createClient();
  const [f, setF] = useState<R>({ nom: '', role: 'oncle', village_zone: '', telephone: '', note: '' });
  const [err, setErr] = useState('');
  const envoyer = async () => {
    setErr('');
    { const et = telErreur(f.telephone); if (et) { setErr(et); return; } }
    const { error } = await sb.rpc('deuil_appel_ajouter', { p_dossier: dossier, p_annuaire: null, p: f });
    if (error) { setErr(msg(error)); return; }
    toast('Ajouté à la liste.'); fait();
  };
  return (
    <form className="ad-pile" onSubmit={(e) => { e.preventDefault(); envoyer(); }}>
      <label className="champ"><span>Nom</span><input className="input" required value={f.nom} maxLength={160} onChange={(e) => setF({ ...f, nom: e.target.value })} /></label>
      <label className="champ"><span>Qui est-ce ?</span>
        <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES_APPEL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="champ"><span>Village ou zone</span><input className="input" value={f.village_zone} maxLength={160} onChange={(e) => setF({ ...f, village_zone: e.target.value })} /></label>
      <ChampTelephone label="Téléphone" valeur={f.telephone} autoComplete="off" onChange={(v) => setF((x) => ({ ...x, telephone: v }))} />
      <label className="champ"><span>Note</span><input className="input" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      {err && <p className="erreur" role="alert">{err}</p>}
      <button className="btn" disabled={f.nom.trim().length < 2}>Ajouter à la liste</button>
    </form>
  );
}
