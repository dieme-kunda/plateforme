'use client';
/**
 * « Ma fiche Allô Cousin » (coups_de_main.sql) : à l'inscription (étape facultative) et en haut de la rubrique Allô Cousin.
 * Pensé pour les anciens : une grosse case par savoir-faire, des phrases simples ; sous chaque case cochée, où (près de chez
 * moi / à distance). (31/12) Plus de choix de manière : tout est « contre participation, à voir entre vous » (maniereEnregistree).
 * Enregistré tout seul (enregistrer_mes_talents). Mineurs : famille proche seulement, ni garde d'enfants ni transport.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { messageErreur } from '@/components/famille/commun';
import { ChampSuggestions, chercherMetiersEmploi } from '@/components/saisie/Suggestions';
import { AVEC_PRECISION, GROUPES_TALENTS, MANIERE_TEXTE, maniereEnregistree, MENTION_ACCORD, MENTION_GARDE, NOTE_MINEUR, type MonTalent, type RefTalent, TALENTS, ZONES } from '@/lib/talents';
import './talents.css';

type Etat = 'pret' | 'envoi' | 'ok' | 'err';

export default function MesTalents({ onNombre, inscription = false }: { onNombre?: (n: number) => void; inscription?: boolean }) {
  const sb = createClient();
  const [refs, setRefs] = useState<RefTalent[]>([]);
  const [choix, setChoix] = useState<Record<string, MonTalent>>({});
  const [masques, setMasques] = useState<MonTalent[]>([]);
  const [mineur, setMineur] = useState(false);
  const [charge, setCharge] = useState(false);
  const [etat, setEtat] = useState<Etat>('pret');
  const [err, setErr] = useState('');
  const modifie = useRef(false);
  const derniere = useRef('');

  useEffect(() => {
    Promise.all([
      sb.from('talents_ref').select('code, groupe, libelle, phrase, ordre, interdit_mineur').eq('actif', true).order('ordre'),
      sb.rpc('mes_talents'),
    ]).then(([r, m]) => {
      if (r.error || m.error) { setErr(messageErreur(r.error ?? m.error)); setCharge(true); return; }
      setRefs((r.data ?? []) as RefTalent[]);
      const d = m.data as { mineur: boolean; metier: string | null; talents: MonTalent[] };
      setMineur(!!d.mineur);
      const man = maniereEnregistree(!!d.mineur);
      const c: Record<string, MonTalent> = {};
      // une ancienne fiche « gratuitement » passe « contre participation » au prochain enregistrement
      (d.talents ?? []).filter((t) => t.statut !== 'masque').forEach((t) => { c[t.code] = { code: t.code, precision: t.precision ?? '', maniere: man, zone: t.zone, statut: t.statut }; });
      // Le métier de la fiche est proposé tout prêt (non coché) : un toucher suffit
      if (!c.metier && d.metier) c._metier = { code: 'metier', precision: d.metier, maniere: man, zone: 'ville' };
      setChoix(c);
      setMasques((d.talents ?? []).filter((t) => t.statut === 'masque'));
      derniere.current = JSON.stringify(charge2payload(Object.fromEntries((d.talents ?? []).filter((t) => t.statut !== 'masque').map((t) => [t.code, t]))));
      setCharge(true);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const nombre = Object.keys(choix).filter((k) => !k.startsWith('_')).length;
  useEffect(() => { onNombre?.(nombre); }, [nombre]); // eslint-disable-line react-hooks/exhaustive-deps

  const enregistrer = useCallback(async (c: Record<string, MonTalent>) => {
    const charge = charge2payload(c);
    const s = JSON.stringify(charge);
    if (s === derniere.current) return;
    setEtat('envoi'); setErr('');
    const { error } = await sb.rpc('enregistrer_mes_talents', { p_talents: charge });
    if (error) { setEtat('err'); setErr(messageErreur(error)); return; }
    derniere.current = s; setEtat('ok');
  }, [sb]);
  // Enregistré tout seul, un instant après le dernier toucher
  useEffect(() => {
    if (!charge || !modifie.current) return;
    const t = setTimeout(() => enregistrer(choix), 900);
    return () => clearTimeout(t);
  }, [choix, charge, enregistrer]);

  const maj = (code: string, v: MonTalent | null) => {
    modifie.current = true;
    setChoix((c) => { const n = { ...c }; if (v) n[code] = v; else delete n[code]; return n; });
  };
  const basculer = (r: RefTalent) => {
    if (choix[r.code]) return maj(r.code, null);
    maj(r.code, { code: r.code, precision: '', maniere: maniereEnregistree(mineur), zone: r.groupe === 'savoirs' && r.code !== 'sport' ? 'les_deux' : 'ville' });
  };

  if (!charge) return <p className="muted" aria-live="polite">Chargement…</p>;
  const metier = choix.metier ?? null;
  const metierPropose = choix._metier?.precision ?? '';
  const autre = choix.autre ?? null;

  const reglages = (t: MonTalent) => (
    <div className="tal-reglages">
      {!mineur && <p className="small muted" style={{ margin: 0 }} data-maniere>{MANIERE_TEXTE}</p>}
      <div className="puces" role="group" aria-label="Où">
        {ZONES.map(([v, l]) => <button key={v} type="button" className="puce-choix" aria-pressed={t.zone === v} onClick={() => maj(t.code, { ...t, zone: v })}>{l}</button>)}
      </div>
      {AVEC_PRECISION[t.code] && (
        <label className="tal-precision"><span>{AVEC_PRECISION[t.code]} <small>(facultatif)</small></span>
          <input className="input" maxLength={80} value={t.precision ?? ''} onChange={(e) => maj(t.code, { ...t, precision: e.target.value })} /></label>)}
    </div>);

  return (
    <div className="tal-moi">
      {!inscription && <p className="tal-intro">Touchez ce que vous savez faire. La famille pourra vous solliciter par la messagerie de la maison : votre numéro n’est jamais montré.</p>}
      {mineur && <p className="tal-note" role="note">{NOTE_MINEUR}</p>}

      {GROUPES_TALENTS.map(([g, titre]) => {
        const liste = refs.filter((r) => r.groupe === g && !(mineur && r.interdit_mineur));
        if (!liste.length) return null;
        return (
          <section key={g} className="tal-groupe" aria-labelledby={`tal-g-${g}`}>
            <h3 id={`tal-g-${g}`}>{titre}</h3>
            <ul className="tal-cases">
              {liste.map((r) => {
                const t = choix[r.code];
                return (
                  <li key={r.code} className={t ? 'tal-oui' : ''}>
                    <button type="button" className="tal-case" aria-pressed={!!t} onClick={() => basculer(r)}>
                      <span className="tal-coche" aria-hidden="true">{t ? '✓' : ''}</span>{r.phrase}
                    </button>
                    {t && reglages(t)}
                  </li>);
              })}
            </ul>
          </section>);
      })}

      <section className="tal-groupe" aria-labelledby="tal-g-metier">
        <h3 id="tal-g-metier">Mon métier</h3>
        <ul className="tal-cases"><li className={metier ? 'tal-oui' : ''}>
          <button type="button" className="tal-case" aria-pressed={!!metier}
            onClick={() => metier ? maj('metier', null) : maj('metier', { code: 'metier', precision: metierPropose, maniere: maniereEnregistree(mineur), zone: 'ville' })}>
            <span className="tal-coche" aria-hidden="true">{metier ? '✓' : ''}</span>{metierPropose && !metier ? `Je propose mon métier : ${metierPropose}` : 'Je propose mon métier'}
          </button>
          {metier && (<>
            <div className="tal-precision"><span id="tal-metier-l">Mon métier</span>
              <ChampSuggestions id="tal-metier" valeur={metier.precision ?? ''} chercher={chercherMetiersEmploi} maxLength={80} placeholder="Par exemple : électricien, coiffeuse"
                onChange={(v) => maj('metier', { ...metier, precision: v })} label="Mon métier" /></div>
            {reglages(metier)}
          </>)}
        </li></ul>
      </section>

      <section className="tal-groupe" aria-labelledby="tal-g-autre">
        <h3 id="tal-g-autre">Autre chose</h3>
        <ul className="tal-cases"><li className={autre ? 'tal-oui' : ''}>
          <button type="button" className="tal-case" aria-pressed={!!autre} onClick={() => autre ? maj('autre', null) : maj('autre', { code: 'autre', precision: '', maniere: maniereEnregistree(mineur), zone: 'ville' })}>
            <span className="tal-coche" aria-hidden="true">{autre ? '✓' : ''}</span>Je sais faire autre chose
          </button>
          {autre && (<>
            <label className="tal-precision"><span>Ce que je sais faire, en quelques mots</span>
              <input className="input" maxLength={80} value={autre.precision ?? ''} placeholder="Par exemple : je répare les vélos" onChange={(e) => maj('autre', { ...autre, precision: e.target.value })} /></label>
            <p className="small muted" style={{ margin: 0 }}>{autre.statut === 'visible' ? 'Relu par la maison : il est montré.' : 'La maison le relit avant de le montrer.'}</p>
            {reglages(autre)}
          </>)}
        </li></ul>
      </section>

      {masques.length > 0 && (
        <div className="tal-note" role="note">
          {masques.map((m) => <p key={m.id} style={{ margin: 0 }}><b>Retiré par le bureau :</b> {refs.find((r) => r.code === m.code)?.libelle ?? m.code}{m.precision ? ` (${m.precision})` : ''}{m.motif ? `. ${m.motif}` : ''}</p>)}
        </div>)}

      <p className="tal-etat" aria-live="polite">{etat === 'envoi' ? 'Enregistrement…' : etat === 'ok' ? 'C’est enregistré.' : ''}</p>
      {err && <p className="erreur" role="alert">{err} <button type="button" className="lien" onClick={() => enregistrer(choix)}>Réessayer</button></p>}
      <p className="small muted tal-mention">{MENTION_ACCORD}{choix.garde_enfants ? ` ${MENTION_GARDE}` : ''}</p>
      {!inscription && <p className="small muted" style={{ margin: 0 }}>Vos savoir-faire apparaissent dans « {TALENTS.titre} », jamais sur le site public.</p>}
    </div>
  );
}

/** Ce qui part à la base : les talents cochés ; métier et « autre » seulement s'ils sont écrits. */
function charge2payload(c: Record<string, MonTalent>) {
  return Object.entries(c)
    .filter(([k, t]) => !k.startsWith('_') && t && !((t.code === 'metier' || t.code === 'autre') && (t.precision ?? '').trim().length < 2))
    .map(([, t]) => ({ code: t.code, precision: (t.precision ?? '').trim() || null, maniere: t.maniere, zone: t.zone }))
    .sort((a, b) => a.code.localeCompare(b.code));
}
