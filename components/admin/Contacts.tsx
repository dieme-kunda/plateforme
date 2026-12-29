'use client';
// Base de contacts : les personnes inscrites aux activités (et celles qui les accompagnent) qui ont accepté
// de recevoir les nouvelles de la maison. Pour les repartager : export tableur, numéros à copier.
import { telCsv, telLisible } from '@/lib/telephone';
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { LIENS_MAISON, nomLien } from '@/lib/rubriques';
import { fmtDate } from '@/lib/donnees';
import { Chargement, copier, correspond, exporterCsv, aujourdhui, messageErreur, telNet, type R, telVu } from './outils';

export default function Contacts() {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [lien, setLien] = useState('tous');
  const [membres, setMembres] = useState<'tous' | 'non'>('non');
  const [ok, setOk] = useState('');
  useEffect(() => { sb.rpc('contacts_maison').then(({ data, error }) => { if (error) { setErr(messageErreur(error)); setL([]); return; } setL((data as R[]) ?? []); }); }, [sb]);
  // Une personne une seule fois (même téléphone, ou même nom sans téléphone)
  const uniques = useMemo(() => {
    const vus = new Map<string, R>();
    for (const c of l ?? []) {
      const cle = c.telephone ? telNet(c.telephone) : `${(c.prenom ?? '').toLowerCase()} ${(c.nom ?? '').toLowerCase()}`;
      const prec = vus.get(cle);
      if (!prec) vus.set(cle, { ...c, activites: [c.activite] });
      else if (!prec.activites.includes(c.activite)) prec.activites.push(c.activite);
    }
    return [...vus.values()];
  }, [l]);
  const vus = uniques.filter((c) => (lien === 'tous' || c.lien_maison === lien) && (membres === 'tous' || !c.membre) && correspond(q, c.prenom, c.nom, c.telephone, c.email));
  if (!l) return <Chargement />;
  return (
    <section className="ad-pile" aria-label="Contacts">
      <p className="muted" style={{ margin: 0 }}>Les personnes venues aux activités qui ont accepté de recevoir les nouvelles de la maison. Elles n’ont pas forcément de compte : c’est la liste à inviter au prochain rendez-vous.</p>
      {err && <p className="erreur" role="alert">{err}</p>}
      <div className="ad-barre" style={{ flexWrap: 'wrap', gap: 8 }}>
        <input className="input" type="search" placeholder="Nom, téléphone, e-mail" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
        <select className="input" value={lien} onChange={(e) => setLien(e.target.value)} style={{ maxWidth: 220 }} aria-label="Lien avec la maison">
          <option value="tous">Tous les liens</option>{LIENS_MAISON.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
        <select className="input" value={membres} onChange={(e) => setMembres(e.target.value as 'tous' | 'non')} style={{ maxWidth: 240 }} aria-label="Membres">
          <option value="non">Pas encore membres</option><option value="tous">Tout le monde</option>
        </select>
        <button className="btn o sm" disabled={!vus.length} onClick={() => exporterCsv(`contacts-dieme-kunda-${aujourdhui()}.csv`,
          ['Prénom', 'Nom', 'Téléphone', 'E-mail', 'Lien avec la maison', 'Membre', 'Venu à', 'Première fois'],
          vus.map((c) => [c.prenom, c.nom ?? '', telCsv(c.telephone), c.email ?? '', nomLien(c.lien_maison), c.membre ? 'oui' : 'non', c.activites.join(' ; '), fmtDate(c.le, { dateStyle: 'short' })]))}>Exporter (tableur)</button>
        <button className="btn o sm" disabled={!vus.some((c) => c.telephone)} onClick={async () => { if (await copier(vus.filter((c) => c.telephone).map((c) => telLisible(c.telephone)).join('\n'))) { setOk('Numéros copiés.'); setTimeout(() => setOk(''), 2500); } }}>Copier les numéros</button>
      </div>
      {ok && <p className="succes" role="status">{ok}</p>}
      <p className="small muted" style={{ margin: 0 }}>{vus.length} personne{vus.length > 1 ? 's' : ''}</p>
      {!vus.length ? <p className="panneau muted" style={{ margin: 0 }}>Personne pour le moment. Les contacts arrivent avec les inscriptions aux activités et au forum.</p> : (
        <div className="fin-table-defile"><table className="table">
          <thead><tr><th>Nom</th><th>Téléphone</th><th>Lien</th><th>Venu à</th></tr></thead>
          <tbody>{vus.map((c, k) => (
            <tr key={k}><td><b>{c.prenom} {c.nom ?? ''}</b>{c.email ? <><br /><small className="muted">{c.email}</small></> : null}{c.membre ? <><br /><small className="muted">membre</small></> : null}</td>
              <td>{c.telephone ? <a href={`tel:${telNet(c.telephone)}`}>{telVu(c.telephone)}</a> : '—'}</td>
              <td>{nomLien(c.lien_maison) || '—'}</td><td>{c.activites.join(', ')}</td></tr>))}</tbody>
        </table></div>
      )}
    </section>
  );
}
