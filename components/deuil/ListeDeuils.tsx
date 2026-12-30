'use client';
/** Les deuils en cours (back-office #deuil) et l'annuaire commun des référents (#deuil/annuaire). */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Chargement, Feuille, Ico, Puces, telNet, useAdmin, Vide, whatsapp, telVu } from '@/components/admin/outils';
import { ETATS_APPEL, libRole, ROLES_ANNUAIRE, STATUTS_AVIS } from '@/lib/deuil';
import { msg, useLecture, type R } from './commun';
import ASuivre from './ASuivre';
import { ChampAdresse } from '@/components/saisie/Suggestions';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur } from '@/lib/telephone';
import './deuil.css';

export default function ListeDeuils({ annuaire }: { annuaire?: boolean }) {
  const { aller, poles } = useAdmin();
  const gardien = poles.some((p) => p.id === 'solidarite' && p.fonction !== 'jeune_releve');
  const [vue, setVue] = useState<'cours' | 'clos'>('cours');
  const { data, err, indispo } = useLecture<R[]>('deuils_en_cours', { p_clos: vue === 'clos' });
  if (annuaire) return <Annuaire />;
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Pôle Solidarité</p><h1>Deuils</h1><p>Un dossier par deuil signalé : le parcours, les personnes à appeler, le calendrier, l’argent, l’avis et sa trace.</p></div>
        <button type="button" className="btn o" onClick={() => aller('deuil' as never, 'annuaire')}><Ico n="carnet" /> Annuaire des référents</button></header>
      <ASuivre ouvrir={(id) => aller('deuil' as never, id)} />
      <MesAppels />
      <Puces label="Dossiers" valeur={vue} changer={setVue} options={[['cours', 'En cours'], ['clos', 'Clos et archivés']]} />
      {indispo ? <Vide titre="Les dossiers de deuil arrivent avec la mise à jour de la base." /> : data === undefined ? <Chargement /> : err ? <p className="erreur" role="alert">{err}</p>
        : !data?.length ? <Vide titre={vue === 'cours' ? 'Aucun deuil en cours.' : 'Aucun dossier clos.'} texte="Quand une famille signale un décès, le dossier s’ouvre ici avec la demande. Vous voyez les dossiers que vous accompagnez, ceux de la direction du pôle, et les caisses si vous êtes à la trésorerie." icone="dossier">
          {gardien && <button type="button" className="btn o sm" onClick={() => aller('deuil' as never, 'annuaire')}>Ouvrir l’annuaire des référents</button>}</Vide> : (
          <ul className="dl-liste-dossiers">
            {(data as R[]).map((x) => {
              const [lib, ton] = STATUTS_AVIS[x.avis_statut] ?? ['', ''];
              return (
                <li key={x.id}>
                  <button type="button" className="ad-carte-demande" onClick={() => aller('deuil' as never, x.demande_id)}>
                    <span className="ad-cd-haut"><span className="etq err">Deuil</span><span className="small">{x.numero} · ouvert le {new Date(x.cree_le).toLocaleDateString('fr-FR')}</span></span>
                    <b>{x.defunt_nom ? `Deuil de ${x.defunt_nom}` : 'Nom du défunt à noter'}{x.defunt_village ? `, ${x.defunt_village}` : ''}</b>
                    <span className="small">{x.role === 'tresorerie' ? 'Trésorerie : caisses et listes' : `Accompagnant : ${x.accompagnant ?? 'à désigner'} · capitaine : ${x.capitaine ?? 'à désigner'}`}</span>
                    <span className="ad-cd-haut"><span className={`etq ${ton}`}>Avis : {lib.toLowerCase()}</span>{x.a_decider > 0 && <span className="etq att">{x.a_decider} décision{x.a_decider > 1 ? 's' : ''} d’argent</span>}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}

/** Intégration V9 (2), R3 : les lignes d'appel qui me sont confiées, avec le numéro (mes_appels_deuil, v9_integ2_correctifs.sql).
 *  Rien d'autre du dossier. Rubrique masquée si je n'ai aucune ligne ou si la base n'a pas encore la fonction. */
function MesAppels() {
  const sb = createClient();
  const { data, charger } = useLecture<R[]>('mes_appels_deuil', {});
  const lignes = (data ?? []) as R[];
  if (!lignes.length) return null;
  const maj = async (a: R, p: R, ok: string) => {
    const { error } = await sb.rpc('deuil_appel_maj', { p_appel: a.id, p });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast(ok); charger();
  };
  const reste = lignes.filter((a) => a.etat !== 'joint').length;
  return (
    <section className="panneau ad-pile" aria-labelledby="dl-mes-appels-t">
      <h2 id="dl-mes-appels-t" className="ad-h2"><Ico n="tel" /> Mes appels à passer <span className="ad-compte">{reste ? `${reste} à joindre` : 'tous joints'}</span></h2>
      <p className="small">L’accompagnant vous a confié ces personnes. Dites ce qui a été fait : il le voit dans le dossier.</p>
      <ul className="dl-appels">
        {lignes.map((a) => (
          <li key={a.id} className={`dl-appel e-${a.etat}`}>
            <div className="dl-appel-qui">
              <b>{a.nom}</b>
              <span>{libRole(a.role)}{a.village_zone ? ` · ${a.village_zone}` : ''}</span>
              <span className="small">{a.defunt_nom ? `Deuil de ${a.defunt_nom}` : 'Deuil en cours'}{a.defunt_village ? `, ${a.defunt_village}` : ''}</span>
              {a.note && <span className="dl-appel-note">{a.note}</span>}
            </div>
            <div className="dl-appel-actions">
              {a.telephone ? <a className="btn o sm" href={`tel:${telNet(a.telephone)}`} aria-label={`Appeler ${a.nom} (${telVu(a.telephone)})`}><Ico n="tel" taille={20} /> {telVu(a.telephone)}</a>
                : <span className="small">Pas de numéro : demandez-le à l’accompagnant.</span>}
              {a.telephone && whatsapp(a.telephone) && <a className="btn o sm" href={whatsapp(a.telephone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp avec ${a.nom}`}><Ico n="whatsapp" taille={20} /></a>}
              <div className="puces" role="group" aria-label={`État de l’appel à ${a.nom}`}>
                {ETATS_APPEL.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={a.etat === k} onClick={() => a.etat !== k && maj(a, { etat: k }, `${a.nom} : ${l.toLowerCase()}.`)}>{l}</button>)}
              </div>
              <NoteMonAppel a={a} maj={maj} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoteMonAppel({ a, maj }: { a: R; maj: (a: R, p: R, ok: string) => void }) {
  const [t, setT] = useState(a.note ?? '');
  return (
    <form className="dl-note-appel" onSubmit={(e) => { e.preventDefault(); maj(a, { note: t }, 'Note enregistrée.'); }}>
      <label className="champ"><span>Ce qui a été dit</span><input className="input" value={t} maxLength={300} onChange={(e) => setT(e.target.value)} /></label>
      <button className="btn o sm" disabled={t === (a.note ?? '')}>Enregistrer</button>
    </form>
  );
}

const VIDE: R = { nom: '', role: 'ancien', village_zone: '', adresse: '', telephone: '', accepte_deuils: false, notes: '', defaut_quarante: false };

function Annuaire() {
  const sb = createClient();
  const { aller } = useAdmin();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const { data, err, indispo, charger } = useLecture<R[]>('annuaire_deuil', { p_q: null, p_role: null });
  const [fiche, setFiche] = useState<R | null>(null);
  const [erreur, setErreur] = useState('');
  const liste = ((data ?? []) as R[]);
  const voitTel = liste.some((a) => a.voit_tel);
  const t = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filtres = liste.filter((a) => (!role || a.role === role) && (!t || `${a.nom} ${a.village_zone ?? ''} ${a.adresse ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(t)));
  const enregistrer = async () => {
    setErreur('');
    const p: R = { ...fiche };
    if (!voitTel) delete p.telephone;
    else { const et = telErreur(p.telephone); if (et) { setErreur(et); return; } }
    if (fiche?.a_pourvoir && fiche.nom && !/à pourvoir|à venir/i.test(fiche.nom)) p.a_pourvoir = false;
    const { error } = await sb.rpc('annuaire_deuil_enregistrer', { p });
    if (error) { setErreur(msg(error)); return; }
    toast('Fiche enregistrée.'); setFiche(null); charger();
  };
  const retirer = async (a: R) => {
    if (!(await confirmer({ question: `Retirer ${a.nom} de l’annuaire ?`, oui: 'Retirer', danger: true }))) return;
    const { error } = await sb.rpc('annuaire_deuil_retirer', { p_id: a.id });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    charger();
  };
  if (indispo) return <div className="ad-page"><Vide titre="L’annuaire arrive avec la mise à jour de la base." /></div>;
  return (
    <div className="ad-page">
      <button className="lien ad-retour" onClick={() => aller('deuil' as never)}><Ico n="retour" /> Tous les deuils</button>
      <header className="ad-titre"><div><p className="lab">Pôle Solidarité et conseil des anciens</p><h1>Annuaire des référents</h1>
        <p>Oncles, anciens, imam ou responsables religieux, référents au pays, pompes funèbres, rapatriement, salles. {voitTel ? 'Vous voyez les téléphones.' : 'Les téléphones sont visibles de la direction du pôle et de l’accompagnant d’un deuil en cours.'}</p></div>
        <button type="button" className="btn" onClick={() => setFiche({ ...VIDE })}><Ico n="plus" /> Ajouter une fiche</button></header>
      {err ? <p className="erreur" role="alert">{err}</p> : data === undefined ? <Chargement /> : (
        <>
          <div className="ad-barre">
            <label className="champ"><span>Chercher</span><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <label className="champ"><span>Rôle</span><select className="input" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Tous</option>{ROLES_ANNUAIRE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </div>
          <ul className="dl-annuaire">
            {filtres.map((a) => (
              <li key={a.id} className={a.a_pourvoir ? 'a-pourvoir' : ''}>
                <div className="dl-ann-qui">
                  <b>{a.nom}</b>
                  <span>{libRole(a.role, ROLES_ANNUAIRE)}{a.village_zone ? ` · ${a.village_zone}` : ''}</span>
                  {a.adresse && <span>{a.adresse}</span>}
                  {a.notes && <span className="dl-appel-note">{a.notes}</span>}
                  <span className="dl-etqs">
                    {a.demo && <span className="etq">Démo</span>}
                    {a.a_pourvoir && <span className="etq att">À pourvoir</span>}
                    {a.defaut_quarante && <span className="etq ok">Proposée pour les 40 jours</span>}
                    {!a.a_pourvoir && (a.accepte_deuils ? <span className="etq ok">Accepte d’être contacté pour les deuils</span> : <span className="etq">N’a pas encore donné son accord</span>)}
                  </span>
                </div>
                <div className="dl-appel-actions">
                  {a.telephone && <a className="btn o sm" href={`tel:${telNet(a.telephone)}`}><Ico n="tel" taille={20} /> {telVu(a.telephone)}</a>}
                  <button type="button" className="btn o sm" onClick={() => setFiche({ ...VIDE, ...a, telephone: a.telephone ?? '' })}><Ico n="crayon" taille={20} /> Modifier</button>
                  <button type="button" className="lien danger" onClick={() => retirer(a)}>Retirer</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Feuille titre={fiche?.id ? 'Modifier la fiche' : 'Ajouter une fiche'} ouverte={!!fiche} fermer={() => setFiche(null)}
        pied={<span className="ad-barre"><button type="button" className="btn o" onClick={() => setFiche(null)}>Annuler</button><button type="button" className="btn" disabled={!fiche || fiche.nom.trim().length < 2} onClick={enregistrer}>Enregistrer</button></span>}>
        {fiche && (
          <div className="ad-pile">
            <label className="champ"><span>Nom</span><input className="input" value={fiche.nom} maxLength={160} onChange={(e) => setFiche({ ...fiche, nom: e.target.value })} /></label>
            <label className="champ"><span>Rôle</span><select className="input" value={fiche.role} onChange={(e) => setFiche({ ...fiche, role: e.target.value })}>{ROLES_ANNUAIRE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="champ"><span>Village ou zone</span><input className="input" value={fiche.village_zone ?? ''} maxLength={160} onChange={(e) => setFiche({ ...fiche, village_zone: e.target.value })} /></label>
            <div className="champ"><label className="champ-lab" htmlFor="deuil-annuaire-adresse">Adresse (salles, pompes funèbres)</label><ChampAdresse id="deuil-annuaire-adresse" label="Adresse (salles, pompes funèbres)" valeur={fiche.adresse ?? ''} maxLength={200} onChange={(v) => setFiche({ ...fiche, adresse: v })} /></div>
            {voitTel && <ChampTelephone label="Téléphone" valeur={fiche.telephone ?? ''} autoComplete="off" onChange={(v) => setFiche((x) => (x ? { ...x, telephone: v } : x))} />}
            <label className="dl-bascule"><input type="checkbox" checked={!!fiche.accepte_deuils} onChange={(e) => setFiche({ ...fiche, accepte_deuils: e.target.checked })} /><span className="dl-bascule-txt"><span>Accepte d’être contacté pour les deuils</span><small>À demander à la personne elle-même.</small></span></label>
            {fiche.role === 'salle' && <label className="dl-bascule"><input type="checkbox" checked={!!fiche.defaut_quarante} onChange={(e) => setFiche({ ...fiche, defaut_quarante: e.target.checked })} /><span className="dl-bascule-txt"><span>Proposer cette salle par défaut pour les 40 jours</span></span></label>}
            <label className="champ"><span>Notes (ce qu’il fait, quand l’appeler)</span><textarea className="input" rows={3} value={fiche.notes ?? ''} maxLength={500} onChange={(e) => setFiche({ ...fiche, notes: e.target.value })} /></label>
            {erreur && <p className="erreur" role="alert">{erreur}</p>}
          </div>
        )}
      </Feuille>
    </div>
  );
}
