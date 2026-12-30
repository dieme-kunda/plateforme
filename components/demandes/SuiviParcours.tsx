'use client';
// Espace des familles, détail d'une demande (parcours_reponse_v2.sql, suivi_famille) :
// « Nous nous en occupons : … », la liste cochable « Ce que vous devez faire », les fiches démarches lisibles avec le lien
// officiel, les coordonnées du service vers lequel la maison oriente. La famille ne voit jamais les notes internes.
// Repli : si la base n'a pas encore le parcours, ou si la maison n'a encore rien proposé, rien ne s'affiche.
import { telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { lienTel, messageBase, type SuiviFamille, type TacheFamille } from '@/lib/parcours';
import './suivi-parcours.css';

/** Ligne qui attend une réponse : une question de l'équipe ou une proposition (rendez-vous, accompagnant). */
const estQuestion = (t: TacheFamille) => t.type === 'a_faire' && /^Répondre à la question/i.test(t.libelle);
const estProposition = (t: TacheFamille) => t.type === 'rdv';
/** Choix proposés dans le libellé : « (oui / non / plus tard) » → Oui, Non, Plus tard. */
const choixDe = (libelle: string) => {
  const m = libelle.match(/\((oui\s*\/[^)]*)\)/i);
  return m ? m[1].split('/').map((x) => x.trim()).filter(Boolean).map((x) => x.charAt(0).toUpperCase() + x.slice(1)) : [];
};

export default function SuiviParcours({ demande, ouverte, onAgi, deuilRecent }: { demande: string; ouverte: boolean; onAgi?: () => void; deuilRecent?: boolean }) {
  const sb = createClient();
  const [s, setS] = useState<SuiviFamille | null>(null);
  const [ouvertes, setOuvertes] = useState<string[]>([]);
  const [err, setErr] = useState(''); const [enCours, setEnCours] = useState('');
  const [textes, setTextes] = useState<Record<string, string>>({});
  const [ecrit, setEcrit] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('suivi_famille', { p_demande: demande });
    if (error) { setS(null); return; } // base pas à jour (fonctionManquante) ou demande non accessible : rien
    setS(data as SuiviFamille);
  }, [sb, demande]);
  useEffect(() => { charger(); }, [charger]);
  // Un nouveau message de la maison peut ajouter des choses à faire : on relit avec les messages
  useEffect(() => {
    const ch = sb.channel(`sp-${demande}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'demande_messages', filter: `demande_id=eq.${demande}` }, () => charger()).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, demande, charger]);

  if (!s) return null;
  const taches = s.ce_que_vous_devez_faire ?? [];
  const nous = s.nous_nous_en_occupons ?? [];
  if (!taches.length && !nous.length) return null;
  const faites = taches.filter((t) => t.faite_le).length;

  // V9 correctifs : la coche change TOUT DE SUITE (avant la réponse du serveur) ; en cas d'erreur, elle revient et un message s'affiche
  const cocher = async (t: TacheFamille) => {
    setErr(''); setEnCours(t.id);
    const { error } = await sb.rpc('cocher_tache', { p_tache: t.id, p_faite: !t.faite_le });
    if (error) { setEnCours(''); setErr(messageBase(error, 'Ce n’est pas enregistré. Réessayez.')); return; }
    await charger(); setEnCours(''); onAgi?.();
  };
  // G5 : répondre là où on lit ; la réponse part dans le fil et coche la ligne (repondre_tache)
  const repondre = async (t: TacheFamille, reponse: string) => {
    if (!reponse.trim()) return;
    setErr(''); setEnCours(t.id);
    const { error } = await sb.rpc('repondre_tache', { p_tache: t.id, p_reponse: reponse.trim() });
    setEnCours('');
    if (error) {
      // Base pas encore à jour : la réponse part comme un message, la ligne se coche
      if (/repondre_tache|could not find|PGRST202|42883/i.test(`${error.code} ${error.message}`)) {
        const q = t.libelle.replace(/^Répondre à (la question|la proposition) : /, '');
        const m = await sb.from('demande_messages').insert({ demande_id: demande, contenu: `${q}\n→ ${reponse.trim()}` });
        if (m.error) { setErr(messageBase(m.error, 'Votre réponse n’est pas partie. Réessayez.')); return; }
        await sb.rpc('cocher_tache', { p_tache: t.id, p_faite: true });
      } else { setErr(messageBase(error, 'Votre réponse n’est pas partie. Réessayez.')); return; }
    }
    setTextes((x) => ({ ...x, [t.id]: '' })); setEcrit('');
    await charger(); onAgi?.();
  };
  const basculer = (id: string) => setOuvertes((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  const fiche = (cle?: string | null) => s.fiches?.find((f) => f.cle === cle);
  const service = (id?: string | null) => s.services?.find((x) => x.id === id);

  return (
    <section className="panneau sp" aria-labelledby="t-sp">
      {/* qui_fait_quoi : « qui doit agir » est dit une seule fois, dans le bandeau du haut (même règle que l'équipe) */}
      {s.etape && <p className="es-lab" id="t-sp" style={{ margin: 0 }}>{s.etape}</p>}

      {taches.length > 0 && (
        <div className="sp-bloc">
          <h3 id={s.etape ? undefined : 't-sp'}>Ce que vous devez faire <small>{faites} sur {taches.length} fait{faites > 1 ? 's' : ''}</small></h3>
          <ul className="sp-taches">
            {taches.map((t) => {
              const f = t.type === 'fiche' ? fiche(t.fiche) : undefined;
              const sv = t.type === 'orientation' ? service(t.service_id) : undefined;
              const vue = ouvertes.includes(t.id);
              return (
                <li key={t.id} className={t.faite_le ? 'fait' : ''}>
                  {t.type === 'piece' ? (
                    <div className="sp-case"><span className="sp-coche" aria-hidden="true">{t.faite_le ? <svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg> : null}</span>
                      <span><b>{t.libelle}</b><small>{t.faite_le ? 'Document accepté par la maison.' : 'Envoyez-le depuis « Documents », plus bas (numéros masqués). La ligne se coche quand la maison l’a accepté.'}</small></span></div>
                  ) : (estQuestion(t) || estProposition(t)) && ouverte && !t.faite_le ? (
                    <div className="es-reponse-tache">
                      <div className="sp-case"><span className="sp-coche" aria-hidden="true" />
                        <span><b>{t.libelle.replace(/^Répondre à (la question|la proposition) : /, '')}</b>
                          {t.detail && <small className="sp-pre">{t.detail}</small>}</span></div>
                      {estProposition(t) ? (
                        <div className="es-actions" style={{ marginTop: 0 }}>
                          <button type="button" className="btn sm" disabled={enCours === t.id} onClick={() => repondre(t, 'Oui, ça me va.')}>Oui, ça me va</button>
                          <button type="button" className="btn o sm" disabled={enCours === t.id} onClick={() => repondre(t, 'Non merci.')}>Non merci</button>
                          <button type="button" className="lien" onClick={() => setEcrit(ecrit === t.id ? '' : t.id)}>Répondre autrement</button>
                        </div>
                      ) : choixDe(t.libelle).length > 0 ? (
                        <div className="puces" role="group" aria-label="Votre réponse">
                          {choixDe(t.libelle).map((c) => <button key={c} type="button" className="puce-choix" disabled={enCours === t.id} onClick={() => repondre(t, c)}>{c}</button>)}
                          <button type="button" className="lien" onClick={() => setEcrit(ecrit === t.id ? '' : t.id)}>Écrire ma réponse</button>
                        </div>
                      ) : null}
                      {(ecrit === t.id || (estQuestion(t) && !choixDe(t.libelle).length)) && (
                        <form className="es-ecrire" onSubmit={(e) => { e.preventDefault(); repondre(t, textes[t.id] ?? ''); }}>
                          <label className="sr" htmlFor={`rep-${t.id}`}>Votre réponse</label>
                          <textarea id={`rep-${t.id}`} className="input" value={textes[t.id] ?? ''} maxLength={1000} placeholder="Votre réponse…"
                            onChange={(e) => setTextes((x) => ({ ...x, [t.id]: e.target.value }))} />
                          <button className="btn sm" disabled={enCours === t.id || !(textes[t.id] ?? '').trim()}>Répondre</button>
                        </form>)}
                    </div>
                  ) : (
                    <label className="sp-case">
                      <input type="checkbox" checked={enCours === t.id ? !t.faite_le : !!t.faite_le} aria-busy={enCours === t.id || undefined} disabled={!ouverte} onChange={() => { if (enCours !== t.id) cocher(t); }} />
                      <span><b>{t.libelle}</b>
                        {t.reponse && <small>Votre réponse : {t.reponse}</small>}
                        {t.echeance && <small>À faire avant le {fmtDate(t.echeance, { day: 'numeric', month: 'long' })}</small>}
                        {t.detail && t.type !== 'orientation' && t.type !== 'fiche' && <small className="sp-pre">{t.detail}</small>}</span>
                    </label>)}
                  {(f || sv) && <button type="button" className="lien" aria-expanded={vue} onClick={() => basculer(t.id)}>{vue ? 'Replier' : f ? 'Lire la fiche' : 'Voir les coordonnées'}</button>}
                  {f && vue && (
                    <div className="sp-fiche">
                      {f.pour_qui && <p><b>Pour qui :</b> {f.pour_qui}</p>}
                      {!!f.etapes?.length && <ol>{f.etapes.map((e, i) => <li key={i}>{typeof e === 'string' ? e : (e?.texte ?? JSON.stringify(e))}</li>)}</ol>}
                      {f.a_garder && <p className="sp-garder"><b>À garder pour vous :</b> {f.a_garder}</p>}
                      <a className="btn o sm" href={f.lien} target="_blank" rel="noopener noreferrer">Ouvrir la page officielle</a>
                      <small>Source : {f.source}{f.source_date ? ` (${f.source_date})` : ''}{f.verifiee_le ? ` · vérifiée par la maison le ${fmtDate(f.verifiee_le, { dateStyle: 'long' })}` : ''}</small>
                    </div>)}
                  {!f && t.type === 'fiche' && t.lien && <a className="lien" href={t.lien} target="_blank" rel="noopener noreferrer">Ouvrir la page officielle</a>}
                  {sv && vue && (
                    <div className="sp-fiche">
                      <p><b>{sv.nom}</b>{sv.pour_qui ? <><br /><small>{sv.pour_qui}</small></> : null}</p>
                      {sv.telephone && <p><a className="btn o sm" href={lienTel(sv.telephone)}>Appeler le {telLisible(sv.telephone)}</a>{sv.telephone_note ? <small> {sv.telephone_note}</small> : null}</p>}
                      {sv.adresse && <p><b>Adresse :</b> {sv.adresse}</p>}
                      {sv.horaires && <p><b>Horaires :</b> {sv.horaires}</p>}
                      {!!sv.a_apporter?.length && <div><b>À apporter :</b><ul>{sv.a_apporter.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
                      {sv.limites && <p><small>{sv.limites}</small></p>}
                      {sv.email && <p><a href={`mailto:${sv.email}`}>{sv.email}</a></p>}
                      {sv.site && <a className="btn o sm" href={sv.site} target="_blank" rel="noopener noreferrer">Site officiel</a>}
                      {sv.verifie_le && <small>Coordonnées vérifiées par la maison le {fmtDate(sv.verifie_le, { dateStyle: 'long' })}.</small>}
                    </div>)}
                  {!sv && t.type === 'orientation' && t.detail && <small className="sp-pre">{t.detail}</small>}
                </li>);
            })}
          </ul>
          <p className="small" style={{ margin: 0 }}>Quand vous cochez une ligne ou répondez, la personne qui suit votre demande est prévenue.</p>
        </div>)}

      {nous.length > 0 && (
        <div className="sp-bloc">
          <h3>De notre côté</h3>
          <ul className="sp-nous">{nous.map((n, i) => (
            <li key={i} className={n.etat === 'fait' ? 'fait' : ''}><span className="sp-pic" aria-hidden="true">{n.etat === 'fait' ? <svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg> : <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>}</span>
              <span>{n.libelle}{n.etat === 'fait' ? <small> · fait{n.fait_le ? ` le ${fmtDate(n.fait_le, { day: 'numeric', month: 'long' })}` : ''}</small> : <small> · en cours</small>}</span></li>))}
          </ul>
        </div>)}

      <p className="erreur" role="alert">{err}</p>
    </section>
  );
}
