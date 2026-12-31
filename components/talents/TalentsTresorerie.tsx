'use client';
// coups_de_main (30/12) : les dons « Talents » annoncés « à la trésorerie ». La trésorière encaisse : reçu « Don Talents »
// (objet don, 754 Dons, jamais le Fonds d'avenir), rapproché du compteur : « à remettre » → « reçu ».
// On voit le donateur et le montant, jamais le talent ni la personne sollicitée.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { eur, messageErreur, type R } from '@/components/admin/outils';
import './talents.css';

const MOYENS: [string, string][] = [['especes', 'Reçu en espèces'], ['cheque', 'Reçu par chèque'], ['virement', 'Reçu par virement']];

export default function TalentsTresorerie() {
  const sb = createClient();
  const [liste, setListe] = useState<R[]>([]);
  const [envoi, setEnvoi] = useState('');
  const charger = useCallback(() => { sb.rpc('talents_dons_a_remettre').then(({ data, error }) => setListe(error ? [] : ((data ?? []) as R[]))); }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const recu = async (d: R, moyen: string) => {
    setEnvoi(d.id);
    const { data, error } = await sb.rpc('talents_encaisser_don', { p_relation: d.id, p_moyen: moyen });
    setEnvoi('');
    if (error) { toast(messageErreur(error), { type: 'err', duree: 7000 }); return; }
    toast(`Don Talents de ${d.donateur} encaissé : reçu ${data}.`, { type: 'ok', duree: 6000 });
    charger();
  };
  if (!liste.length) return null;
  const total = liste.reduce((s, d) => s + Number(d.montant ?? 0), 0);
  return (
    <section className="panneau tal-treso" aria-labelledby="tal-treso-t">
      <h3 id="tal-treso-t">Dons « Talents » à remettre</h3>
      <p className="tal-treso-total">{liste.length} don{liste.length > 1 ? 's' : ''} promis · {eur(total)} en tout</p>
      <p className="small" style={{ margin: 0 }}>Des membres ont promis un petit don après une mise en relation. Quand la personne vous le remet, touchez « Reçu » : le reçu « Don Talents » part au registre (754 Dons, jamais le Fonds d’avenir).</p>
      <ul className="tal-treso-liste">
        {liste.map((d) => (
          <li key={d.id}>
            <span><b>{d.donateur}</b><span className="tal-treso-m">{eur(d.montant)}</span><small>Promis le {fmtDate(d.annonce_le, { day: 'numeric', month: 'long' })}</small></span>
            <span className="tal-rel-actions">
              {MOYENS.map(([m, l]) => <button key={m} type="button" className={`btn${m === 'especes' ? '' : ' o'}`} disabled={!!envoi} onClick={() => recu(d, m)}>{envoi === d.id && m === 'especes' ? 'Encaissement…' : l}</button>)}
            </span>
          </li>))}
      </ul>
    </section>
  );
}
