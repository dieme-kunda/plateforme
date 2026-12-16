'use client';
// Encaisser une inscription à une activité (organisateur ou trésorerie) : moyen en tuiles, référence facultative,
// montant pré-rempli (prix × personnes). Crée un reçu R- et coche « payé » (le « payé » ne se coche plus à la main).
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Feuille, Ico, eur, messageErreur, vibrer, type R } from '../outils';
import { MOYENS_ENCAISSEMENT, libMoyen, lireMontant, saisieMontant } from './commun';

const AIDE: Record<string, string> = {
  especes: 'À remettre au trésorier', cheque: 'À l’ordre de Diémé Kunda', helloasso: 'Payé en ligne',
  virement: 'Reçu sur le compte', carte_bancaire: 'Terminal de paiement',
};

export function FeuilleEncaisserInscription({ ins, titre, fermer, fait }: { ins: R; titre: string; fermer: () => void; fait: (numero: string) => void }) {
  const sb = createClient();
  const nb = Math.max(1, Number(ins.nb_personnes || 1));
  const du = Math.round(Number(ins.prix ?? 0) * nb * 100) / 100;
  const [moyen, setMoyen] = useState<string>('');
  const [reference, setReference] = useState('');
  const [montant, setMontant] = useState(Number.isInteger(du) ? String(du) : du.toFixed(2).replace('.', ','));
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [numero, setNumero] = useState('');
  const m = lireMontant(montant);
  const ok = !!moyen && Number.isFinite(m) && m > 0 && !envoi;

  const valider = async () => {
    if (!ok) return;
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('encaisser_inscription', { p_inscription: ins.id, p_moyen: moyen, p_reference: reference.trim() || null, p_montant: m });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(60); setNumero(String(data));
  };

  if (numero) return (
    <Feuille titre="Paiement enregistré" ouverte fermer={() => fait(numero)} pied={<button className="btn xl plein" onClick={() => fait(numero)}>Terminé</button>}>
      <div className="ad-fait">
        <Ico n="ok" taille={48} />
        <p className="lab">Reçu</p>
        <b className="fin-num grand">{numero}</b>
        <p><b>{eur(m)}</b> · {libMoyen(moyen)} · {ins.nom}</p>
        <p className="small">Le reçu est au registre de la trésorerie. {moyen === 'especes' || moyen === 'cheque' ? 'Remettez l’argent au trésorier pour le dépôt en banque.' : ''}</p>
      </div>
    </Feuille>
  );

  return (
    <Feuille titre={`Encaisser · ${ins.nom}`} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!ok} onClick={valider}>
        {envoi ? 'Enregistrement…' : !moyen ? 'Choisissez le moyen de paiement' : `Encaisser ${Number.isFinite(m) && m > 0 ? eur(m) : ''}`}</button></>}>
      <div className="ad-pile">
        <p>{titre} · {nb} personne{nb > 1 ? 's' : ''}{Number(ins.prix) > 0 ? ` × ${eur(ins.prix)}` : ''}</p>
        <fieldset className="ad-fs"><legend className="lab">Moyen de paiement</legend>
          <div className="tuiles petites">
            {MOYENS_ENCAISSEMENT.map((k) => (
              <button key={k} type="button" className="tuile" aria-pressed={moyen === k} onClick={() => setMoyen(k)}><b>{libMoyen(k)}</b><span>{AIDE[k]}</span></button>
            ))}
          </div>
        </fieldset>
        <label className="champ"><span>Montant (€)</span>
          <input className="input fin-gros" inputMode="decimal" value={montant} onChange={(e) => setMontant(saisieMontant(e.target.value))} />
          {Number.isFinite(m) && m !== du && <small>Montant prévu : {eur(du)}. Vérifiez avant de valider.</small>}</label>
        {moyen && moyen !== 'especes' && (
          <label className="champ"><span>Référence (facultatif)</span>
            <input className="input" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder={moyen === 'cheque' ? 'N° du chèque' : 'N° de transaction'} autoComplete="off" /></label>
        )}
        <p className="small">Un reçu numéroté est créé : il ne s’efface jamais. Une erreur se corrige par un remboursement.</p>
      </div>
    </Feuille>
  );
}
