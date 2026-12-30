'use client';
/**
 * Le suivi d'un deuil côté équipe (lot « deuil », fonction deuil_suivi) : l'étape réelle, qui suit, « Je prends ce deuil »,
 * « Confier à… », le compte rendu d'appel en 3 touches (jointe / pas de réponse / rappeler à…), le lieu du décès et
 * « Prévenir le Village ». La permanence décès et la présidence voient l'étape, les appels et qui suit : jamais la demande
 * ni les échanges. Les textes qui partent (famille, Village) sont fixes, écrits en base.
 */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { Feuille, Ico } from '@/components/admin/outils';
import { heureFr, momentFr } from '@/lib/deuil';
import { msg, useLecture, type R } from './commun';

const ISSUES: Record<string, string> = { joint: 'Famille jointe', pas_joint: 'Pas de réponse', rappeler: 'À rappeler' };
const LIEUX: [string, string][] = [['france', 'En France'], ['senegal', 'Au Sénégal'], ['autre_pays', 'Dans un autre pays']];
const FONCTIONS: Record<string, string> = { responsable: 'responsable', adjoint: 'adjoint', charge_mission: 'chargé de mission' };

/** Rendu seul (permanence, présidence : pas d'accès au dossier) ou au-dessus du dossier (accompagnant, direction). */
export default function SuiviDeuil({ id, recharger, sinon }: { id: string; recharger?: () => void; sinon?: React.ReactNode }) {
  const { data: s, indispo, charger } = useLecture<R>('deuil_suivi', { p_id: id });
  if (indispo || s === undefined) return null;
  if (!s) return <>{sinon ?? null}</>;
  const toutRecharger = () => { charger(); recharger?.(); };
  return <Panneau s={s} recharger={toutRecharger} />;
}

function Panneau({ s, recharger }: { s: R; recharger: () => void }) {
  const sb = createClient();
  const [confier, setConfier] = useState(false);
  const [rappel, setRappel] = useState(false);
  const [prisLe, setPrisLe] = useState<number | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [note, setNote] = useState('');
  const [lieu, setLieu] = useState('');
  const tzF = (s.famille?.fuseau as string) || 'Europe/Paris';
  const ailleurs = tzF !== 'Europe/Paris';
  const rpc = async (fn: string, args: R, ok: string) => {
    setEnvoi(true);
    const { error } = await sb.rpc(fn, args);
    setEnvoi(false);
    if (error) { toast(msg(error), { type: 'err' }); return false; }
    toast(ok); recharger(); return true;
  };
  const prendre = async () => { if (await rpc('deuil_prendre', { p_demande: s.demande_id }, 'Vous suivez ce deuil. La permanence et la direction le savent.')) setPrisLe(Date.now()); };
  // (E3) le message dit la vérité : soit plus personne ne suit, soit l'accompagnant d'avant reprend le deuil ; la permanence et la direction sont prévenues
  const annuler = async () => {
    setEnvoi(true);
    const { data, error } = await sb.rpc('deuil_annuler_prise', { p_demande: s.demande_id });
    setEnvoi(false);
    if (error) { toast(msg(error), { type: 'err' }); return; }
    const nom = (data as R | null)?.accompagnant?.nom as string | undefined;
    toast(nom ? `Prise annulée : ${nom} suit de nouveau ce deuil. Il ou elle est prévenu(e), la permanence aussi.`
              : 'Prise annulée : le deuil n’a plus d’accompagnant. La permanence et la direction sont prévenues.');
    setPrisLe(null); recharger();
  };
  const noter = async (issue: string, rappelerLe?: string) => {
    const ok = await rpc('noter_appel_deuil', { p_demande: s.demande_id, p_issue: issue, p_rappeler_le: rappelerLe ?? null, p_note: note.trim() || null, p_lieu: lieu || null },
      issue === 'joint' ? 'Appel noté : famille jointe. La direction Solidarité est prévenue.' : issue === 'pas_joint' ? 'Appel noté. La famille voit que la maison a essayé de la joindre.' : 'Rappel noté. La famille voit l’heure du rappel.');
    if (ok) { setNote(''); setLieu(''); setRappel(false); }
  };
  const village = s.village as R | null;
  const appels = (s.appels as R[]) ?? [];
  return (
    <section className="panneau ad-pile dl-suivi" aria-labelledby="dl-suivi-t">
      <h2 id="dl-suivi-t" className="ad-h2"><Ico n="relance" /> Le suivi du deuil <span className="pastille grande">{s.etape_libelle}</span></h2>
      <p className="dl-suivi-qui">
        {s.accompagnant ? <>Suivi par <b>{s.accompagnant.moi ? 'vous' : s.accompagnant.nom}</b>.</> : <b className="dl-suivi-alerte">Personne ne suit encore ce deuil.</b>}
        {' '}{s.numero}{s.famille?.prenom ? ` · famille de ${s.famille.prenom}` : ''}
        {ailleurs && <> · la famille vit {s.famille.heure_locale} : il y est <b>{heureFr(new Date(), tzF)}</b> (à Paris : {heureFr(new Date(), 'Europe/Paris')})</>}
      </p>
      {s.role !== 'equipe' && <p className="small">Vous voyez l’étape, les appels et qui suit. La demande, les échanges et les phrases notées par l’accompagnant restent entre la famille, son accompagnant et la direction Solidarité.</p>}
      {s.sans_geste && <SansGeste s={s} />}

      {(s.peut_prendre || s.peut_confier || prisLe) && (
        <div className="ad-barre">
          {s.peut_prendre && <button type="button" className="btn" disabled={envoi} onClick={prendre}>Je prends ce deuil</button>}
          {s.peut_confier && <button type="button" className="btn o" disabled={envoi} onClick={() => setConfier(true)}>Confier à…</button>}
          {prisLe && s.accompagnant?.moi && Date.now() - prisLe < 10 * 60e3 && <button type="button" className="lien" disabled={envoi} onClick={annuler}>Annuler ma prise</button>}
        </div>
      )}

      {s.peut_noter_appel && (
        <div className="dl-suivi-appel" role="group" aria-labelledby="dl-suivi-appel-t">
          <p id="dl-suivi-appel-t" className="lab">J’ai appelé la famille</p>
          <div className="dl-3touches">
            <button type="button" className="btn" disabled={envoi} onClick={() => noter('joint')}><Ico n="ok" taille={20} /> Famille jointe</button>
            <button type="button" className="btn o" disabled={envoi} onClick={() => noter('pas_joint')}>Pas de réponse</button>
            <button type="button" className="btn o" disabled={envoi} onClick={() => setRappel(true)}><Ico n="horloge" taille={20} /> Rappeler à…</button>
          </div>
          <details className="dl-suivi-plus">
            <summary>Ajouter le lieu du décès ou une phrase</summary>
            <div className="ad-pile">
              <fieldset className="dl-lieu"><legend>Où le décès a-t-il eu lieu ?</legend>
                {LIEUX.map(([k, l]) => <label key={k}><input type="radio" name="dl-lieu" checked={lieu === k} onChange={() => setLieu(k)} /> {l}</label>)}
              </fieldset>
              <label className="champ"><span>Une phrase pour l’accompagnant et la direction Solidarité (jamais envoyée à la famille, pas lue par la permanence). Pas de détail médical.</span>
                <input className="input" value={note} maxLength={280} onChange={(e) => setNote(e.target.value)} /></label>
            </div>
          </details>
        </div>
      )}

      {s.prochain_rappel && <p className="dl-suivi-rappel"><Ico n="horloge" taille={20} /> Rappel promis à la famille : <b>{momentFr(s.prochain_rappel, tzF)}</b></p>}

      {appels.length > 0 && (
        <ul className="dl-suivi-appels" aria-label="Derniers appels à la famille">
          {appels.slice(0, 5).map((a) => (
            <li key={a.id}><b>{ISSUES[a.issue] ?? (a.issue ? a.issue : '')}</b> <span>{momentFr(a.le, tzF)}{a.par ? ` · ${a.moi ? 'vous' : a.par}` : ''}</span>
              {a.issue === 'rappeler' && a.rappeler_le && <small>Rappel prévu {momentFr(a.rappeler_le, tzF)}</small>}
              {a.note && <small>{a.note}</small>}</li>
          ))}
        </ul>
      )}

      {s.dossier_id && (
        <p className="small dl-suivi-lieu">
          {s.lieu_deces ? <>Décès {({ france: 'en France', senegal: 'au Sénégal', autre_pays: `dans un autre pays${s.pays_deces ? ` (${s.pays_deces})` : ''}` } as R)[s.lieu_deces]}</> : 'Lieu du décès pas encore noté'}
          {' · '}{s.rapatriement ? 'rapatriement à organiser (démarches consulaires, transport du corps)' : s.lieu_deces || s.inhumation ? 'pas de rapatriement' : 'rapatriement : à voir avec la famille'}
        </p>
      )}

      {village && <Village s={s} v={village} recharger={recharger} />}

      <Feuille titre="Confier ce deuil" ouverte={confier} fermer={() => setConfier(false)}>
        <div className="ad-pile">
          <p className="small">À un membre du pôle Solidarité. Il reçoit tout de suite une notification qui sonne, avec le lien du dossier.</p>
          <ul className="dl-annuaire-choix">
            {((s.candidats as R[]) ?? []).map((c) => (
              <li key={c.id}><div><b>{c.nom}</b><span>{FONCTIONS[c.fonction] ?? c.fonction}</span></div>
                <button type="button" className="btn o sm" disabled={envoi} onClick={async () => { if (await rpc('deuil_confier', { p_demande: s.demande_id, p_profil: c.id }, `Deuil confié à ${c.nom}.`)) setConfier(false); }}>Confier</button></li>
            ))}
          </ul>
        </div>
      </Feuille>
      <FeuilleRappel ouverte={rappel} fermer={() => setRappel(false)} tzF={tzF} envoi={envoi} valider={(iso) => noter('rappeler', iso)} />
    </section>
  );
}

/** (E0) « Sans geste de l'accompagnant depuis… » : famille jointe, accompagnant nommé, rien de noté par lui. Ses gestes seulement :
 *  un appel de la permanence ou du président ne compte pas. Les relances (lui, puis direction, présidence, bureau) partent du serveur. */
function SansGeste({ s }: { s: R }) {
  const g = s.sans_geste as R;
  const moi = !!s.accompagnant?.moi;
  const qui = (s.accompagnant?.nom as string) || 'L’accompagnant';
  const prenom = qui.split(' ')[0];
  return (
    <p className="dl-suivi-sansgeste" role="status">
      <Ico n="horloge" taille={20} />
      <span>
        {moi
          ? (g.jamais ? <>Ce deuil vous est confié depuis <b>{g.duree}</b> et rien n’est encore noté : appelez la famille, puis notez l’appel ci-dessous.</>
                      : <>Rien de noté par vous dans ce deuil depuis <b>{g.duree}</b> : appelez la famille.</>)
          : (g.jamais ? <><b>{prenom}</b> n’a encore rien noté depuis qu’on lui a confié ce deuil (<b>{g.duree}</b>).</>
                      : <><b>{prenom}</b> n’a rien noté dans ce deuil depuis <b>{g.duree}</b>.</>)}
        {!moi && s.peut_confier && <> Relancez {prenom}, ou « Confier à… » quelqu’un d’autre.</>}
        {!moi && !s.peut_confier && <> La direction Solidarité est prévenue.</>}
      </span>
    </p>
  );
}

/** « Rappeler à… » : dans 30 min, 1 h, 2 h, ou un jour et une heure (dans les 48 heures). */
function FeuilleRappel({ ouverte, fermer, tzF, envoi, valider }: { ouverte: boolean; fermer: () => void; tzF: string; envoi: boolean; valider: (iso: string) => void }) {
  const [libre, setLibre] = useState('');
  const dans = (min: number) => new Date(Date.now() + min * 60e3).toISOString();
  return (
    <Feuille titre="Rappeler la famille à…" ouverte={ouverte} fermer={fermer}>
      <div className="ad-pile">
        <p className="small">La famille voit l’heure du rappel dans son espace{tzF !== 'Europe/Paris' ? ', avec l’heure de chez elle' : ''}. Si le rappel n’est pas noté 15 minutes après, vous êtes relancé.</p>
        <div className="ad-barre">
          {[[30, 'Dans 30 min'], [60, 'Dans 1 h'], [120, 'Dans 2 h']].map(([m, l]) => (
            <button key={m} type="button" className="btn o" disabled={envoi} onClick={() => valider(dans(m as number))}>{l} <small>({heureFr(new Date(Date.now() + (m as number) * 60e3), 'Europe/Paris')})</small></button>
          ))}
        </div>
        <form className="dl-liste-ajout" onSubmit={(e) => { e.preventDefault(); if (libre) valider(new Date(libre).toISOString()); }}>
          <label className="champ"><span>Un autre moment (votre heure)</span>
            <input className="input" type="datetime-local" value={libre} onChange={(e) => setLibre(e.target.value)} /></label>
          <button className="btn sm" disabled={!libre || envoi}>Noter le rappel</button>
        </form>
        {libre && <p className="small">Soit {momentFr(new Date(libre).toISOString(), tzF)}.</p>}
      </div>
    </Feuille>
  );
}

/** Prévenir le Village : avec l'accord de la famille (dans son espace, ou dit au téléphone et noté ici). Texte fixe, sans détail médical. */
function Village({ s, v, recharger }: { s: R; v: R; recharger: () => void }) {
  const sb = createClient();
  const [oral, setOral] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const envoyer = async () => {
    setEnvoi(true);
    const { error } = await sb.rpc('deuil_prevenir_village', { p_dossier: s.dossier_id, p_accord_oral: !v.accord && oral });
    setEnvoi(false);
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast('Le pôle Village est prévenu : il fait le lien avec l’association du village.'); recharger();
  };
  return (
    <div className="dl-suivi-village">
      <p className="lab">Le Village{v.nom ? ` · ${v.nom}` : ''}</p>
      {v.prevenu_le ? <p className="small"><Ico n="ok" taille={18} /> Prévenu le {new Date(v.prevenu_le).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' })}, avec l’accord de la famille{v.accord_moyen === 'appel' ? ' (donné au téléphone)' : ''}.</p>
        : !v.nom ? <p className="small">Le village n’est pas encore noté : demandez-le à la famille (parcours, « Joindre »).</p>
        : !v.pole ? <p className="small">Le pôle Village n’a personne en poste : prévenez le village par téléphone, avec l’accord de la famille.</p>
        : v.peut_prevenir ? (
          <div className="ad-pile">
            <p className="small">Le pôle Village & Développement fait le lien avec l’association du village. Le message est fixe : le nom du défunt s’il est noté, le village, et votre prénom à contacter. Jamais la cause ni un détail médical.</p>
            {v.accord ? <p className="small"><b>La famille a dit oui dans son espace.</b></p>
              : <label className="dl-bascule"><input type="checkbox" checked={oral} onChange={(e) => setOral(e.target.checked)} /><span className="dl-bascule-txt"><span>La famille a dit oui au téléphone</span><small>Sans son accord, rien ne part. Elle peut aussi le dire dans son espace.</small></span></label>}
            <button type="button" className="btn o sm" disabled={envoi || (!v.accord && !oral)} onClick={envoyer}>Prévenir le Village</button>
          </div>
        ) : <p className="small">{v.accord ? 'La famille est d’accord : son accompagnant prévient le Village.' : 'L’accompagnant demande l’accord de la famille avant de prévenir le Village.'}</p>}
    </div>
  );
}
