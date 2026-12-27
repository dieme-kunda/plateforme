'use client';
// Résumé d'une demande pour qui ne la traite pas (gouvernement, présidence, secrétariat, direction d'un autre pôle) :
// une ligne de liste_demandes_bo (BACKOFFICE_CONTRAT §3.2), jamais la description, les réponses, l'échange ni les pièces (D1).
// Actions possibles, toutes tracées par la base :
//  - « Dossier de [prénom] » (dossier_personne) ;
//  - « Réorienter vers un autre service » : reorienter_demande (gouvernement, présidence, secrétariat, direction du pôle actuel) ;
//    elle remplace la mise à jour directe du pôle, que le gouvernement ne peut plus faire ;
//  - « Attribuer un référent » / « Je m'en occupe » : attribuer_referent (gouvernement) ; se nommer soi-même hors de son pôle
//    est inscrit au journal (reprise_demande), et c'est le seul chemin du bureau vers l'échange.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { SERVICES, STATUTS_DEMANDE, TON_STATUT, fmtDate } from '@/lib/donnees';
import { paramDossier } from '@/lib/dossier';
import { Ico, nomDe, useAdmin, type R } from './outils';

export default function ResumeDemande({ l, retour, recharger, ouvrir, libelleRetour = 'Toutes les demandes' }: {
  l: R; retour: () => void; recharger: () => void | Promise<void>; ouvrir?: () => void; libelleRetour?: string;
}) {
  const sb = createClient();
  const { aller, gouv, direction, secretariat, poles, moi, membres } = useAdmin();
  const conf = l.niveau === 'confidentiel';
  const terminee = ['resolue', 'close'].includes(l.statut);
  const dirige = poles.some((p) => p.id === l.pole_id && p.dirige);
  const peutReorienter = !conf && !terminee && (gouv || !!direction || !!secretariat || dirige);
  const peutAttribuer = !terminee && gouv;
  const [services, setServices] = useState<R[]>([]);
  const [equipe, setEquipe] = useState<R[]>([]);
  const [action, setAction] = useState<'' | 'reorienter' | 'attribuer' | 'moi'>('');
  const [choix, setChoix] = useState('');
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    if (!peutReorienter) return;
    sb.from('services').select('id,nom,pole_id,confidentiel').order('ordre').then(({ data }) => {
      const lus = ((data as R[]) ?? []).length ? (data as R[]) : (SERVICES as R[]);
      setServices(lus.filter((s) => !s.confidentiel && s.id !== 'sante'));
    });
  }, [sb, peutReorienter]);
  useEffect(() => {
    if (!peutAttribuer || !l.pole_id) return;
    sb.from('pole_membres').select('profil_id,fonction').eq('pole_id', l.pole_id).then(({ data }) => {
      const ids = ((data as R[]) ?? []).filter((x) => x.fonction !== 'jeune_releve').map((x) => x.profil_id as string);
      setEquipe(ids.map((id) => membres.find((m) => m.id === id) ?? { id, prenom: 'Membre du pôle', nom: '' }));
    });
  }, [sb, peutAttribuer, l.pole_id, membres]);

  const faire = async (fn: () => PromiseLike<{ error: any }>, message: string) => {
    setErr(''); setOk(''); setEnvoi(true);
    const { error } = await fn();
    setEnvoi(false);
    if (error) {
      setErr(error.code === 'PGRST202' || error.code === '42883' ? 'Cette action arrive avec la mise à jour de la base. En attendant, voyez avec le pôle.'
        : error.code === 'P0001' && error.message ? error.message : 'L’action n’a pas abouti. Réessayez.');
      return;
    }
    setAction(''); setChoix(''); setOk(message); await recharger();
  };
  const cible = !conf ? paramDossier({ personne: l.personne_id, demande: l.id }) : null;
  const prenom = String(l.personne ?? '').trim().split(/\s+/)[0] || 'la personne';
  const nomService = (id: string) => services.find((s) => s.id === id)?.nom ?? id;

  return (
    <div className="ad-page">
      <button className="lien ad-retour" onClick={retour}><Ico n="retour" /> {libelleRetour}</button>
      <header className="ad-titre">
        <div>
          <p className="lab">{[l.numero, conf ? '' : l.service, l.pole].filter(Boolean).join(' · ')}</p>
          <h1>{conf ? 'Accompagnement confidentiel' : (l.objet || l.service)}</h1>
          <div className="ad-fiche-pastilles">
            <span className={`pastille grande ${TON_STATUT[l.statut] ?? ''}`}>{STATUTS_DEMANDE[l.statut] ?? l.statut}</span>
            {l.urgente && <span className="pastille err grande">Urgent</span>}
            {l.en_retard && <span className="pastille err grande">En retard</span>}
            {conf && <span className="pastille grande"><Ico n="cadenas" taille={18} /> Confidentiel</span>}
          </div>
        </div>
      </header>

      <section className="panneau ad-pile">
        <h2 className="ad-h2">Résumé</h2>
        {!conf && <p style={{ margin: 0 }}><b>Pour : {l.personne || 'personne non nommée'}</b>{l.par_un_proche && l.auteur ? ` · demandé par ${l.auteur}` : ''}</p>}
        <p className="small" style={{ margin: 0 }}>Reçue le {fmtDate(l.created_at, { dateStyle: 'long' })}{l.updated_at ? ` · mise à jour le ${fmtDate(l.updated_at, { dateStyle: 'long' })}` : ''}</p>
        {!conf && <p style={{ margin: 0 }}>{l.referent ? `Référent : ${l.referent}` : 'Sans référent pour le moment.'}</p>}
        <p className="muted" style={{ margin: 0 }}>{conf
          ? 'Demande de santé : seuls le référent et la direction du pôle Solidarité en lisent le contenu.'
          : 'Le contenu de la demande, les réponses de la famille, l’échange et les pièces restent au pôle qui la traite.'}</p>
        <div className="ad-item-actions">
          {cible && <button className="btn o sm" onClick={() => aller('dossier', cible)}><Ico n="dossier" taille={22} /> Dossier de {prenom}</button>}
          {ouvrir && l.niveau === 'complet' && <button className="btn sm" onClick={ouvrir}>Ouvrir la demande</button>}
        </div>
      </section>

      {(peutReorienter || peutAttribuer) && (
        <section className="panneau ad-pile">
          <h2 className="ad-h2">Orienter</h2>
          {!action && (
            <div className="ad-item-actions">
              {peutReorienter && <button className="btn o sm" onClick={() => setAction('reorienter')}>Réorienter vers un autre service</button>}
              {peutAttribuer && <button className="btn o sm" onClick={() => setAction('attribuer')}>Attribuer un référent</button>}
              {peutAttribuer && l.referent == null && <button className="lien" onClick={() => setAction('moi')}>Je m’en occupe moi-même</button>}
            </div>)}
          {action === 'reorienter' && (
            <form className="pc-form" onSubmit={(e) => { e.preventDefault(); if (choix) faire(() => sb.rpc('reorienter_demande', { p_demande: l.id, p_service: choix }), `Demande confiée au service « ${nomService(choix)} ». Le pôle est prévenu.`); }}>
              <label className="champ"><span>Nouveau service</span>
                <select className="input" value={choix} onChange={(e) => setChoix(e.target.value)} required>
                  <option value="">Choisir…</option>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></label>
              <p className="small" style={{ margin: 0 }}>Le référent actuel est retiré et le nouveau pôle est prévenu. Une demande de santé ne se réoriente pas.</p>
              <span className="em-actions"><button className="btn sm" disabled={!choix || envoi}>Réorienter</button>
                <button type="button" className="btn sm o" onClick={() => setAction('')}>Annuler</button></span>
            </form>)}
          {action === 'attribuer' && (
            <form className="pc-form" onSubmit={(e) => { e.preventDefault(); if (choix) faire(() => sb.rpc('attribuer_referent', { p_demande: l.id, p_referent: choix }), 'Référent attribué. Il est prévenu par le pôle.'); }}>
              <label className="champ"><span>Référent (membre du pôle)</span>
                <select className="input" value={choix} onChange={(e) => setChoix(e.target.value)} required>
                  <option value="">Choisir…</option>
                  {equipe.map((m) => <option key={m.id} value={m.id}>{nomDe(m)}</option>)}</select></label>
              {!equipe.length && <p className="small" style={{ margin: 0 }}>Ce pôle n’a encore personne : nommez d’abord une équipe (Organisation › Équipe et rôles), ou prenez la demande vous-même.</p>}
              <span className="em-actions"><button className="btn sm" disabled={!choix || envoi}>Attribuer</button>
                <button type="button" className="btn sm o" onClick={() => setAction('')}>Annuler</button></span>
            </form>)}
          {action === 'moi' && (
            <div className="pc-confirme">
              <p>Vous devenez référent de cette demande : vous lirez l’échange avec la famille et lui répondrez. C’est inscrit au journal.</p>
              <span className="em-actions"><button className="btn sm" disabled={envoi} onClick={() => faire(() => sb.rpc('attribuer_referent', { p_demande: l.id, p_referent: moi.id }), 'Vous êtes référent de cette demande.')}>Oui, je m’en occupe</button>
                <button type="button" className="btn sm o" onClick={() => setAction('')}>Annuler</button></span>
            </div>)}
          {ok && <p className="succes" role="status">{ok}</p>}
          {err && <p className="erreur" role="alert">{err}</p>}
        </section>)}
    </div>
  );
}
