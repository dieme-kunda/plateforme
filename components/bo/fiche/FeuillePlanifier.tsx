'use client';
// qui_fait_quoi : « Planifier un appel ou un rendez-vous » — un vrai rendez-vous, comme une prise de rendez-vous en ligne :
// la façon (appel, visite, visio, sur place), le jour ET l'heure (à venir, jamais la nuit sauf deuil et urgence), qui s'en charge,
// pourquoi. La famille le voit dans son espace (« Pape vous appelle jeudi 31 décembre à 18 h »), avec un rappel la veille.
// Différent de « Faire le point », qui NOTE un appel qui a eu lieu.
// ChoixRendezVous (façon + jour + heure) sert aussi au « Prochain contact » du composeur.
import { useEffect, useMemo, useState } from 'react';
import type { ModeRendezVous, Uuid } from '@/lib/bo/types';
import { planifierRendezVous } from '@/lib/bo/api';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import { useFiche } from './contexte';
import { Erreur, Interrupteur, Pilules, Zone } from './champs';
import { erreur, estNuit, heureMots, isoParis, jourMots, jourParis, quandMots } from './outils';

export const MODES: { v: ModeRendezVous; mot: string; icone: string }[] = [
  { v: 'appel', mot: 'Appel', icone: 'tel' }, { v: 'visite', mot: 'Visite', icone: 'lieu' },
  { v: 'visio', mot: 'Visio', icone: 'bulle' }, { v: 'sur_place', mot: 'Sur place', icone: 'pole' },
];
const SUGGESTIONS: Record<ModeRendezVous, string[]> = {
  appel: ['Faire le point', 'Lire le courrier ensemble', 'Préparer le dossier'],
  visite: ['Visite à domicile', 'Visite à l’hôpital', 'Accompagner à un rendez-vous'],
  visio: ['Faire le point', 'Remplir le dossier ensemble'],
  sur_place: ['À la permanence', 'Avec l’avocate de la maison'],
};

/** Les heures proposées : toutes les 15 minutes, de 8 h à 20 h 45 (la nuit seulement pour un deuil ou une urgence). */
export function heuresPossibles(nuit = false) {
  const l: string[] = [];
  for (let h = nuit ? 0 : 8; h <= (nuit ? 23 : 20); h++) for (const m of [0, 15, 30, 45]) l.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  return l;
}
const motHeure = (h: string) => h.replace(':', ' h ').replace(' h 00', ' h').replace(/^0/, '');

/** Ce que la famille lira, comme la base l'écrira (_qf_rdv_json). */
export function phraseRendezVous(mode: ModeRendezVous, iso: string, qui: string, lieu?: string) {
  const q = quandMots(iso);
  const quand = `${q} à ${heureMots(iso)}`;
  const base = mode === 'appel' ? `${qui} vous appelle ${quand}` : mode === 'visio' ? `${qui} vous retrouve en visio ${quand}`
    : mode === 'visite' ? `${qui} passe vous voir ${quand}` : `Rendez-vous avec ${qui} ${quand}`;
  return `${base}${lieu?.trim() ? `, ${lieu.trim()}` : ''}`;
}

export type ValeurRdv = { mode: ModeRendezVous; jour: string; heure: string };

/** La façon, le jour et l'heure. Le jour : aujourd'hui, demain, après-demain ou une date ; l'heure : par quart d'heure. */
export function ChoixRendezVous({ v, changer, nuit, sansMode }: { v: ValeurRdv; changer: (v: ValeurRdv) => void; nuit?: boolean; sansMode?: boolean }) {
  const j0 = jourParis(0), j1 = jourParis(1), j2 = jourParis(2);
  const raccourci = v.jour === j0 ? 'j0' : v.jour === j1 ? 'j1' : v.jour === j2 ? 'j2' : 'autre';
  const heures = heuresPossibles(nuit);
  const liste = heures.includes(v.heure) ? heures : [...heures, v.heure].sort();
  return (
    <div className="fd-rdv-choix">
      {!sansMode && <Pilules etiquette="Comment" valeur={v.mode} changer={(m) => changer({ ...v, mode: m })} choix={MODES.map((m) => ({ v: m.v, mot: m.mot, icone: m.icone }))} />}
      <Pilules etiquette="Quel jour" valeur={raccourci} changer={(k) => changer({ ...v, jour: k === 'j0' ? j0 : k === 'j1' ? j1 : k === 'j2' ? j2 : v.jour })}
        choix={[{ v: 'j0', mot: 'Aujourd’hui' }, { v: 'j1', mot: 'Demain' }, { v: 'j2', mot: 'Après-demain' }, { v: 'autre', mot: 'Autre jour', icone: 'calendrier' }] as { v: 'j0' | 'j1' | 'j2' | 'autre'; mot: string; icone?: string }[]} />
      <div className="fd-jourheure" role="group" aria-label="Jour et heure">
        <label><span className="bo-meta">Jour</span>
          <input type="date" className="fd-input" value={v.jour} min={j0} onChange={(e) => e.target.value && changer({ ...v, jour: e.target.value })} /></label>
        <label><span className="bo-meta">Heure</span>
          <select className="fd-input" value={v.heure} onChange={(e) => changer({ ...v, heure: e.target.value })}>
            {liste.map((h) => <option key={h} value={h}>{motHeure(h)}</option>)}
          </select></label>
      </div>
    </div>
  );
}

/** Vérifie un rendez-vous avant de l'envoyer à la base (qui vérifie aussi). */
export function erreurRendezVous(iso: string, nuitPermise: boolean) {
  if (new Date(iso).getTime() < Date.now() + 5 * 60000) return 'Choisissez un jour et une heure à venir.';
  if (estNuit(iso) && !nuitPermise) return 'Jamais entre 21 h et 8 h, sauf deuil et urgence. Choisissez une autre heure.';
  return '';
}

export default function FeuillePlanifier({ fermer, depart, remplaceId }: { fermer: () => void; depart?: Partial<ValeurRdv> & { objet?: string }; remplaceId?: Uuid }) {
  const { sb, id, fiche, prenom, recharger, montrer, moiId } = useFiche();
  const nuitPermise = fiche.demande.deuil || fiche.demande.urgente;
  const [v, setV] = useState<ValeurRdv>({ mode: depart?.mode ?? 'appel', jour: depart?.jour ?? jourParis(1), heure: depart?.heure ?? '10:00' });
  const [objet, setObjet] = useState(depart?.objet ?? '');
  const [lieu, setLieu] = useState('');
  const [visible, setVisible] = useState(true);
  const [resp, setResp] = useState<string | null>(moiId);
  const [membres, setMembres] = useState<{ id: string; prenom: string }[]>([]);
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  // les points déjà prévus (à venir) : le nouveau rendez-vous peut remplacer l'un d'eux
  const prevus = useMemo(() => fiche.besoins.flatMap((b) => b.accompagnement).concat(fiche.hors_besoin)
    .filter((a) => a.etat === 'a_faire' && ['point_suivi', 'rdv', 'appel'].includes(a.type) && (a.rdv_le ?? a.echeance) && new Date((a.rdv_le ?? a.echeance)!).getTime() > Date.now() - 3600e3)
    .sort((a, b) => String(a.rdv_le ?? a.echeance).localeCompare(String(b.rdv_le ?? b.echeance))), [fiche]);
  const [remplace, setRemplace] = useState<string | null>(remplaceId ?? prevus.find((a) => a.type === 'point_suivi' && !a.mode)?.id ?? null);
  useEffect(() => {
    void (async () => {
      const { data } = await sb.from('pole_membres').select('profil_id, fonction').eq('pole_id', fiche.demande.pole_id);
      const ids = ((data ?? []) as { profil_id: string; fonction: string }[]).filter((m) => m.fonction !== 'jeune_releve').map((m) => m.profil_id);
      if (moiId && !ids.includes(moiId)) ids.unshift(moiId);
      if (!ids.length) return;
      const { data: pr } = await sb.rpc('noms_profils', { p_ids: ids });
      setMembres(ids.map((x) => ({ id: x, prenom: ((pr ?? []) as { id: string; prenom: string | null }[]).find((p) => p.id === x)?.prenom ?? 'Un membre' })));
    })();
  }, [sb, fiche.demande.pole_id, moiId]);
  const iso = isoParis(v.jour, Number(v.heure.slice(0, 2)), Number(v.heure.slice(3)));
  const qui = membres.find((m) => m.id === resp)?.prenom ?? 'Vous';
  const lit = phraseRendezVous(v.mode, iso, qui === 'Vous' ? 'La maison' : qui, v.mode === 'visite' || v.mode === 'sur_place' ? lieu : undefined);

  const planifier = async () => {
    const e = erreurRendezVous(iso, nuitPermise); if (e) { setMsg(e); return; }
    if ((v.mode === 'visite' || v.mode === 'sur_place') && !lieu.trim()) { setMsg('Dites où : la ville ou le lieu (jamais une adresse complète ici).'); return; }
    setEnCours(true); setMsg('');
    const r = await planifierRendezVous(sb, id, { le: iso, mode: v.mode, objet: objet.trim() || undefined, lieu: lieu.trim() || undefined,
      responsable_id: resp ?? undefined, visible, remplace: remplace ?? undefined });
    setEnCours(false);
    if (r.error) { setMsg(erreur(r.error)); return; }
    await recharger();
    montrer(`C’est planifié : ${jourMots(iso)} à ${heureMots(iso)}.${visible ? ` ${prenom} le voit dans son espace, avec un rappel la veille.` : ''}`);
    fermer();
  };
  return (
    <Feuille titre="Planifier un appel ou un rendez-vous" ouverte fermer={fermer}
      sousTitre={`Un jour et une heure. ${prenom} le voit dans son espace. Pour noter un appel qui a déjà eu lieu : « Faire le point ».`}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" disabled={enCours} onClick={planifier}><Icone n="calendrier" />{enCours ? 'Enregistrement…' : 'Planifier'}</button>]}>
      <Zone titre="Comment et quand" id="fp-quand">
        <ChoixRendezVous v={v} changer={setV} nuit={nuitPermise} />
      </Zone>
      <Zone titre="Pourquoi" aide="facultatif" id="fp-objet">
        <div className="fd-pilules" role="group" aria-label="Suggestions">
          {SUGGESTIONS[v.mode].map((s) => <button key={s} type="button" className="fd-pil" aria-pressed={objet === s} onClick={() => setObjet(objet === s ? '' : s)}>{objet === s && <Icone n="coche" />}{s}</button>)}
        </div>
        <label className="fd-ligne-champ bloc"><span className="bo-sr">En quelques mots</span>
          <input className="fd-input" maxLength={200} value={objet} onChange={(e) => setObjet(e.target.value)} placeholder="Ou écrivez-le en quelques mots" /></label>
        {(v.mode === 'visite' || v.mode === 'sur_place') && (
          <label className="fd-ligne-champ bloc"><span>Où <span className="bo-meta">la ville ou le lieu (« Champigny, chez elle », « Hôpital Henri-Mondor »)</span></span>
            <input className="fd-input" maxLength={120} value={lieu} onChange={(e) => setLieu(e.target.value)} /></label>)}
      </Zone>
      {membres.length > 1 && (
        <Zone titre="Qui s’en charge" id="fp-qui">
          <Pilules etiquette="Qui s’en charge" valeur={resp} changer={setResp} choix={membres.map((m) => ({ v: m.id, mot: m.id === moiId ? `Moi (${m.prenom})` : m.prenom }))} />
          {resp !== moiId && <p className="bo-meta">{qui} est prévenu{fiche.prochaine.suivie_par && fiche.prochaine.suivie_par.id !== resp && fiche.prochaine.suivie_par.id !== moiId ? `, et ${fiche.prochaine.suivie_par.prenom} qui suit la demande aussi` : ''}.</p>}
        </Zone>)}
      {prevus.length > 0 && (
        <Zone titre="Déjà prévu" id="fp-prevu">
          {prevus.map((a) => (
            <label key={a.id} className="fd-coche petit"><input type="checkbox" checked={remplace === a.id} onChange={(e) => setRemplace(e.target.checked ? a.id : null)} />
              <span>Remplace « {a.question ?? a.libelle} », {quandMots((a.rdv_le ?? a.echeance)!)} à {heureMots((a.rdv_le ?? a.echeance)!)}</span></label>))}
        </Zone>)}
      <Zone>
        <Interrupteur on={visible} changer={setVisible} etiquette={`${prenom} le voit dans son espace`}>{prenom} le voit dans son espace, avec un rappel la veille</Interrupteur>
        {visible && <p className="fd-note riz"><Icone n="lire" />Ce que {prenom} lira : « {lit} ».</p>}
      </Zone>
      <Erreur texte={msg} />
    </Feuille>
  );
}
