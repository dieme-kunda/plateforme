'use client';
// Espace des familles, détail d'une demande (parcours_reponse_v2.sql, suivi_famille) :
// « Nous nous en occupons : … », la liste cochable « Ce que vous devez faire », les fiches démarches lisibles avec le lien
// officiel, les coordonnées du service vers lequel la maison oriente. La famille ne voit jamais les notes internes.
// Repli : si la base n'a pas encore le parcours, ou si la maison n'a encore rien proposé, rien ne s'affiche.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { lienTel, messageBase, type SuiviFamille, type TacheFamille } from '@/lib/parcours';
import './suivi-parcours.css';

export default function SuiviParcours({ demande, ouverte, onAgi }: { demande: string; ouverte: boolean; onAgi?: () => void }) {
  const sb = createClient();
  const [s, setS] = useState<SuiviFamille | null>(null);
  const [ouvertes, setOuvertes] = useState<string[]>([]);
  const [err, setErr] = useState(''); const [enCours, setEnCours] = useState('');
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

  const cocher = async (t: TacheFamille) => {
    setErr(''); setEnCours(t.id);
    const { error } = await sb.rpc('cocher_tache', { p_tache: t.id, p_faite: !t.faite_le });
    setEnCours('');
    if (error) { setErr(messageBase(error, 'Ce n’est pas enregistré. Réessayez.')); return; }
    await charger(); onAgi?.();
  };
  const basculer = (id: string) => setOuvertes((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  const fiche = (cle?: string | null) => s.fiches?.find((f) => f.cle === cle);
  const service = (id?: string | null) => s.services?.find((x) => x.id === id);

  return (
    <section className="panneau sp" aria-labelledby="t-sp">
      {s.etape && <p className="es-lab" id="t-sp" style={{ margin: 0 }}>{s.etape}{s.attendu_de === 'famille' && ouverte ? ' · à vous de jouer' : ''}</p>}

      {nous.length > 0 && (
        <div className="sp-bloc">
          <h3>Nous nous en occupons</h3>
          <ul className="sp-nous">{nous.map((n, i) => (
            <li key={i} className={n.etat === 'fait' ? 'fait' : ''}><span aria-hidden="true">{n.etat === 'fait' ? '✓' : '⏳'}</span>
              <span>{n.libelle}{n.etat === 'fait' ? <small> · fait{n.fait_le ? ` le ${fmtDate(n.fait_le, { day: 'numeric', month: 'long' })}` : ''}</small> : <small> · en cours</small>}</span></li>))}
          </ul>
        </div>)}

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
                    <div className="sp-case"><span className="sp-coche" aria-hidden="true">{t.faite_le ? '✓' : ''}</span>
                      <span><b>{t.libelle}</b><small>{t.faite_le ? 'Document accepté par la maison.' : 'Envoyez-le depuis « Documents », plus bas (numéros masqués). La ligne se coche quand la maison l’a accepté.'}</small></span></div>
                  ) : (
                    <label className="sp-case">
                      <input type="checkbox" checked={!!t.faite_le} disabled={!ouverte || enCours === t.id} onChange={() => cocher(t)} />
                      <span><b>{t.libelle}</b>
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
                      {sv.telephone && <p><a className="btn o sm" href={lienTel(sv.telephone)}>Appeler le {sv.telephone}</a>{sv.telephone_note ? <small> {sv.telephone_note}</small> : null}</p>}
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
          <p className="small" style={{ margin: 0 }}>Quand vous cochez une ligne, la personne qui suit votre demande est prévenue.</p>
        </div>)}
      <p className="erreur" role="alert">{err}</p>
    </section>
  );
}
