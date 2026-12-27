'use client';
/** « Sur quoi aimeriez-vous être aidé ? » (lot L2b) : plusieurs choix, facultatif, modifiable à tout moment.
 *  Sert à vous envoyer les bonnes informations. Jamais montré au gouvernement ni dans le répertoire.
 *  « Santé et handicap » : vu seulement par le pôle Solidarité, avec votre accord (case à cocher). */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import '@/components/avocate/avocate.css';

type Choix = { code: string; libelle: string; aide?: string | null; sante?: boolean };
type Etat = { choix: Choix[]; coches: string[]; en_attente: { code: string; libelle: string }[]; sante_accord: boolean; scolarite_enfants: string[]; partage_poles: boolean };

export default function MesBesoins({ inscription, ouvertDepart }: { inscription?: boolean; ouvertDepart?: boolean }) {
  const sb = createClient();
  const [e, setE] = useState<Etat | null>(null);
  const [absent, setAbsent] = useState(false);
  const [coches, setCoches] = useState<string[]>([]);
  const [accord, setAccord] = useState(false);
  const [autreOuvert, setAutreOuvert] = useState(false);
  const [autre, setAutre] = useState('');
  const [ouvert, setOuvert] = useState(!!ouvertDepart || !!inscription);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [fait, setFait] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_besoins');
    if (error) { setAbsent(true); return; }
    const x = data as Etat; setE(x); setCoches(x.coches ?? []); setAccord(!!x.sante_accord);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  if (absent) return null;   // base pas encore à jour : rien n'est proposé
  if (!e) return <p className="muted" aria-live="polite">…</p>;

  const sante = e.choix.find((c) => c.sante);
  const basculer = (c: string) => setCoches((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]));
  const libelleDe = (c: string) => e.choix.find((x) => x.code === c)?.libelle ?? e.en_attente.find((x) => x.code === c)?.libelle ?? c;
  const enregistrer = async () => {
    if (sante && coches.includes(sante.code) && !accord) { setErr('Pour « Santé et handicap », cochez la case d’accord, ou retirez ce choix.'); return; }
    setErr(''); setEnvoi(true);
    const { data, error } = await sb.rpc('enregistrer_besoins', { p_codes: coches, p_sante_accord: accord, p_autre: autreOuvert && autre.trim() ? autre.trim() : null });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    const x = data as Etat; setE(x); setCoches(x.coches ?? []); setAccord(!!x.sante_accord); setAutre(''); setAutreOuvert(false);
    toast('C’est enregistré. Vous pouvez changer quand vous voulez.'); setFait(true);
    if (!inscription) setOuvert(false);
  };

  if (!ouvert) return (
    <div className="bs">
      {coches.length ? <ul className="bs-resume" aria-label="Mes besoins">{coches.map((c) => <li key={c}>{libelleDe(c)}</li>)}</ul>
        : <p style={{ margin: 0 }}>Dites-nous sur quoi vous aimeriez être aidé : nous vous enverrons les bonnes informations.</p>}
      <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>{coches.length ? 'Modifier' : 'Choisir'}</button>
    </div>
  );

  return (
    <div className="bs" role="group" aria-labelledby="bs-titre">
      <div>
        <h3 id="bs-titre" style={{ margin: 0, fontSize: 'var(--t-h3, 24px)' }}>Sur quoi aimeriez-vous être aidé ?</h3>
        <p className="muted" style={{ margin: '4px 0 0' }}>Facultatif. Plusieurs choix possibles, modifiables à tout moment. Vous recevrez les informations utiles (jamais la nuit). Seuls les pôles concernés le savent : ni le répertoire, ni le gouvernement.</p>
      </div>
      <ul className="bs-liste">
        {e.choix.map((c) => (
          <li key={c.code}>
            <label className="bs-choix"><input type="checkbox" checked={coches.includes(c.code)} onChange={() => basculer(c.code)} />
              <span><b>{c.libelle}</b>{c.aide && <small>{c.aide}</small>}
                {c.code === 'aide_scolarite' && e.scolarite_enfants.length > 0 && <small>Déjà indiqué pour {e.scolarite_enfants.join(', ')} dans sa fiche : le pôle Éducation le sait déjà{e.partage_poles ? '' : ' (si vous acceptez le partage avec les pôles)'}.</small>}</span></label>
            {c.sante && coches.includes(c.code) && (
              <label className="coche bs-accord" style={{ marginTop: 8 }}><input type="checkbox" checked={accord} onChange={(ev) => setAccord(ev.target.checked)} />
                <span><b>J’accepte que le pôle Solidarité, et lui seul, sache que j’ai besoin d’aide pour la santé ou un handicap.</b> Aucun détail médical n’est demandé.</span></label>)}
          </li>))}
        {e.en_attente.map((c) => (
          <li key={c.code}><label className="bs-choix"><input type="checkbox" checked={coches.includes(c.code)} onChange={() => basculer(c.code)} />
            <span><b>{c.libelle}</b><small>Proposé par vous : l’équipe le range bientôt dans la liste.</small></span></label></li>))}
        <li>
          <label className="bs-choix"><input type="checkbox" checked={autreOuvert} onChange={() => setAutreOuvert((v) => !v)} /><span><b>Autre</b><small>En quelques mots</small></span></label>
          {autreOuvert && <label className="champ" style={{ marginTop: 8 }}><span>Votre besoin, en quelques mots</span>
            <input className="input" value={autre} maxLength={60} onChange={(ev) => setAutre(ev.target.value)} placeholder="Exemple : retraite au Sénégal" />
            <small>Rien de médical ici, ni aucun numéro. Pour la santé, cochez « Santé et handicap ».</small></label>}
        </li>
      </ul>
      {err && <p className="erreur" role="alert">{err}</p>}
      {fait && inscription && <p className="succes" role="status">✓ Enregistré</p>}
      <div className="es-actions" style={{ marginTop: 0 }}>
        <button type="button" className="btn" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer mes choix'}</button>
        {!inscription && <button type="button" className="btn o" onClick={() => { setCoches(e.coches); setAccord(e.sante_accord); setOuvert(false); setErr(''); }}>Annuler</button>}
      </div>
    </div>
  );
}
