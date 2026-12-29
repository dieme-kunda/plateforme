'use client';
// Champ de téléphone unique de la plateforme (demande du président du 29/12) : l'indicatif du pays au début (France +33 par
// défaut, modifiable : Belgique, Sénégal, Côte d'Ivoire…), puis le numéro. Enregistre le format international E.164.
// - Un numéro collé avec +XX ou 00XX bascule l'indicatif tout seul ; le 0 national (France, Belgique…) est retiré.
// - Un ancien numéro enregistré « 06 12 34 56 78 » s'ouvre en +33 sans être réécrit tant qu'on n'y touche pas ; un ancien
//   numéro sans indicatif qui n'est pas français s'ouvre tel quel, avec une invitation à choisir le pays.
// - Accessibilité : vrai <select> natif (clavier, lecteurs d'écran, roue du téléphone), étiquette reliée au champ, cibles de
//   52 px, tient sur 360 px ; le changement automatique d'indicatif est annoncé.
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { analyser, drapeau, EN_TETE_TEL, isoDuPays, lireStocke, normaliser, PAYS_DEFAUT_TEL, PAYS_TEL, paysTel, telAvertissement, telErreur, telNational, telSuggestion } from '@/lib/telephone';
import './telephone.css';

type Props = {
  valeur: string | null | undefined;
  onChange: (v: string) => void;
  /** Étiquette visible. Sans étiquette, le champ seul est rendu (le parent fournit l'étiquette : `labelledBy`). */
  label?: ReactNode;
  facultatif?: boolean;
  aide?: ReactNode;
  id?: string;
  labelledBy?: string;
  describedBy?: string;
  invalide?: boolean;
  disabled?: boolean;
  autoComplete?: string;
  /** Pays proposé quand le champ est vide (code ISO ou nom français, ex. le pays de résidence de la fiche). */
  paysDefaut?: string | null;
  /** Numéros courts des services (3949, 115…) acceptés. */
  court?: boolean;
  placeholder?: string;
  className?: string;
  inputStyle?: CSSProperties;
  autoFocus?: boolean;
};

const EXEMPLES: Record<string, string> = { FR: '06 12 34 56 78', BE: '0470 12 34 56', SN: '77 123 45 67', CI: '07 01 23 45 67', ML: '70 12 34 56',
  GM: '701 2345', GW: '955 123 456', GN: '621 23 45 67', MR: '22 12 34 56', ES: '612 345 678', IT: '312 345 6789', GB: '07700 900123',
  DE: '0151 23456789', CH: '078 123 45 67', US: '212 555 1234', MA: '06 12 34 56 78' };

type Etat = { iso: string; saisie: string; aConfirmer: boolean; lu?: string };

function depuisValeur(v: string | null | undefined, defaut: string): Etat {
  const s = (v ?? '').trim();
  if (!s) return { iso: defaut, saisie: '', aConfirmer: false };
  const intl = /^[^\d]*\+/.test(s) || s.replace(/\D/g, '').startsWith('00');
  // ancien numéro sans indicatif : lu dans le pays du membre (s'il est connu), sinon en France ; montré pour qu'il corrige
  const a = lireStocke(s, defaut);
  if (a) {
    const doute = !intl && (a.pays.iso !== 'FR' || defaut !== 'FR');
    return { iso: a.pays.iso, saisie: telNational(a), aConfirmer: false,
      lu: doute ? `Ce numéro a été enregistré sans indicatif : il est lu avec l’indicatif +${a.pays.code} (${a.pays.nom}). Si ce n’est pas le bon pays, touchez +${a.pays.code} et choisissez-le.` : undefined };
  }
  if (intl) return { iso: defaut, saisie: s, aConfirmer: false };
  // illisible dans le pays du membre comme en France : montré tel quel, pays à confirmer
  return { iso: defaut, saisie: s, aConfirmer: s.replace(/\D/g, '').length >= 4 };
}

export default function ChampTelephone({ valeur, onChange, label, facultatif, aide, id, labelledBy, describedBy, invalide, disabled, autoComplete = 'tel',
  paysDefaut, court, placeholder, className, inputStyle, autoFocus }: Props) {
  const uid = useId().replace(/:/g, '');
  const idChamp = id ?? `tel-${uid}`;
  const defaut = useMemo(() => {
    const iso = paysDefaut ? (/^[A-Za-z]{2}$/.test(paysDefaut) ? paysDefaut.toUpperCase() : isoDuPays(paysDefaut)) : null;
    return iso && PAYS_TEL.some((p) => p.iso === iso) ? iso : PAYS_DEFAUT_TEL;
  }, [paysDefaut]);
  const [e, setE] = useState<Etat>(() => depuisValeur(valeur, defaut));
  const [annonce, setAnnonce] = useState('');
  const [touche, setTouche] = useState(false);
  const emis = useRef<string>((valeur ?? '').trim());

  // Valeur changée par le parent (fiche rechargée, formulaire remis à zéro) : on relit
  useEffect(() => {
    const v = (valeur ?? '').trim();
    if (v === emis.current) return;
    emis.current = v;
    setE(depuisValeur(v, defaut));
    setTouche(false);
  }, [valeur, defaut]);
  // Champ encore vide : il suit le pays proposé (pays de résidence choisi plus loin, par exemple)
  useEffect(() => { setE((x) => (!x.saisie && !emis.current ? { ...x, iso: defaut } : x)); }, [defaut]);

  const emettre = (v: string) => { emis.current = v; onChange(v); };
  const pays = paysTel(e.iso);

  const taper = (texte: string) => {
    let iso = e.iso, saisie = texte;
    if (/^\s*(\+|00)/.test(texte)) {
      const a = analyser(texte, iso, { court });
      // indicatif hors de la liste (+672…) : le texte reste tel quel, avec son indicatif (averti, pas refusé)
      if (a.pays.iso !== 'ZZ' && (a.e164 || (a.etat === 'vide' && a.international && texte.replace(/\D/g, '').length >= 1))) {
        if (a.pays.iso !== iso) setAnnonce(`Indicatif changé : ${a.pays.nom}, +${a.pays.code}.`);
        iso = a.pays.iso;
        saisie = a.nsn ? (texte.replace(/\D/g, '').length > a.pays.code.length + 3 ? telNational(a) : a.nsn) : '';
      }
    }
    // numéro complet : le pays se recalcule (outre-mer ↔ métropole), à chaque saisie
    if (!/^\s*(\+|00)/.test(saisie)) {
      const b = analyser(saisie, iso, { court });
      if (b.etat === 'ok' && b.pays.iso !== 'ZZ' && b.pays.iso !== iso) { iso = b.pays.iso; setAnnonce(`Indicatif : ${b.pays.nom}, +${b.pays.code}.`); }
    }
    setE({ iso, saisie, aConfirmer: false });
    emettre(normaliser(saisie, iso, { court }));
  };
  const choisir = (iso: string) => {
    setAnnonce('');
    // un numéro tapé avec son propre indicatif le perd : c'est le pays choisi qui compte désormais
    const saisie = analyser(e.saisie, iso, { court }).international ? e.saisie.replace(/^\s*(\+|00)\d{1,3}[\s.-]*/, '') : e.saisie;
    setE({ iso, saisie, aConfirmer: false });
    emettre(normaliser(saisie, iso, { court }));
  };
  // Quitter le champ ne fait que remettre en forme : jamais d'écriture tant que la personne n'a pas tapé, choisi un pays
  // ou confirmé celui qui est affiché (ancien numéro sans indicatif).
  const quitter = () => {
    setTouche(true);
    if (e.aConfirmer || e.lu || !e.saisie.trim()) return;
    const a = analyser(e.saisie, e.iso, { court });
    if (a.etat === 'special' || a.pays.iso === 'ZZ' || !a.e164) return;
    if (a.pays.iso !== e.iso) setAnnonce(`Indicatif : ${a.pays.nom}, +${a.pays.code}.`);
    setE((x) => ({ ...x, iso: a.pays.iso, saisie: telNational(a) }));
  };
  const confirmer = () => {
    setE((x) => ({ ...x, lu: undefined }));
    emettre(normaliser(e.saisie, e.iso, { court }));
    setAnnonce(`Indicatif confirmé : ${pays.nom}, +${pays.code}.`);
  };

  const valeurCourante = (valeur ?? '').trim();
  const erreur = touche && !e.aConfirmer && valeurCourante ? telErreur(valeurCourante, { court, pays: defaut }) : null;
  const doute = touche && !erreur && valeurCourante ? telAvertissement(valeurCourante) : null;
  const suggestion = touche && !erreur && valeurCourante ? telSuggestion(valeurCourante) : null;
  const note = e.aConfirmer ? 'Ce numéro a été enregistré sans indicatif : vérifiez le pays devant le numéro, puis corrigez-le si besoin.' : erreur ?? doute ?? e.lu ?? '';
  const idNote = `${idChamp}-note`;
  const decrit = [describedBy, note ? idNote : null].filter(Boolean).join(' ') || undefined;
  const tete = EN_TETE_TEL.map(paysTel);
  const valeurSelect = EN_TETE_TEL.includes(e.iso) ? `t:${e.iso}` : e.iso;

  const ligne = (
    <div className={`tel-ligne${disabled ? ' tel-off' : ''}`}>
      <div className="tel-pays">
        <span className="tel-pays-vu" aria-hidden="true"><span className="tel-drapeau">{drapeau(pays.iso)}</span>+{pays.code}<svg viewBox="0 0 24 24" className="tel-chevron"><path d="M6 9l6 6 6-6" /></svg></span>
        <select className="tel-select" value={valeurSelect} disabled={disabled} onChange={(x) => choisir(x.target.value.replace(/^t:/, ''))}
          aria-label={`Indicatif du pays${typeof label === 'string' ? ` (${label})` : ''}`} title={`${pays.nom} (+${pays.code})`}>
          <optgroup label="Les plus fréquents">
            {tete.map((p) => <option key={`t${p.iso}`} value={`t:${p.iso}`}>{drapeau(p.iso)} {p.nom} (+{p.code})</option>)}
          </optgroup>
          <optgroup label="Tous les pays">
            {PAYS_TEL.filter((p) => !EN_TETE_TEL.includes(p.iso)).map((p) => <option key={p.iso} value={p.iso}>{drapeau(p.iso)} {p.nom} (+{p.code})</option>)}
          </optgroup>
        </select>
      </div>
      <input id={idChamp} className="input tel-input" type="tel" inputMode="tel" autoComplete={autoComplete} maxLength={30} value={e.saisie} disabled={disabled}
        placeholder={placeholder ?? EXEMPLES[pays.iso] ?? ''} aria-labelledby={labelledBy} aria-describedby={decrit}
        aria-invalid={invalide || !!erreur || undefined} autoFocus={autoFocus} style={inputStyle}
        onChange={(x) => taper(x.target.value)} onBlur={quitter} />
    </div>
  );
  const bas = <>
    <p id={idNote} className={`tel-note${erreur ? ' tel-note-err' : ''}`} hidden={!note}>{note}</p>
    {e.lu && !disabled && <button type="button" className="btn o sm tel-confirmer" onClick={confirmer}>Oui, c’est bien +{pays.code} ({pays.nom})</button>}
    {suggestion && !disabled && <button type="button" className="btn o sm tel-confirmer" onClick={() => choisir(suggestion.iso)}>Utiliser +{paysTel(suggestion.iso).code} ({paysTel(suggestion.iso).nom})</button>}
    <span className="sr" aria-live="polite">{annonce}</span>
  </>;

  if (!label) return <div className={`tel-nu ${className ?? ''}`}>{ligne}{bas}</div>;
  return (
    <div className={`champ tel-champ ${className ?? ''}`}>
      <span><label htmlFor={idChamp}>{label}</label>{facultatif && <em className="tel-facultatif"> (facultatif)</em>}</span>
      {ligne}
      {bas}
      {aide && <small>{aide}</small>}
    </div>
  );
}
