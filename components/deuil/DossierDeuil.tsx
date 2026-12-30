'use client';
/**
 * Dossier de deuil (back-office, vue #deuil/<demande ou dossier>). Un seul dossier par demande « Deuil » : tout ce que L2
 * fait (urgent d'office, permanence décès, relances de nuit, parcours sante:deuil) continue dans la demande.
 * Équipe (accompagnant, direction Solidarité) : tout. Trésorerie seule : les caisses et les listes.
 */
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur, telLisible } from '@/lib/telephone';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { Chargement, Feuille, Ico, Puces, telNet, useAdmin, Vide, whatsapp } from '@/components/admin/outils';
import { GUIDE_VOYAGE, RECIT, STATUTS_AVIS } from '@/lib/deuil';
import { msg, TexteRecit, useLecture, type R } from './commun';
import Parcours from './Parcours';
import Appels from './Appels';
import Calendrier from './Calendrier';
import Argent from './Argent';
import Avis from './Avis';
import Trace from './Trace';
import SuiviDeuil from './Suivi';
import ListeDeuils from './ListeDeuils';
import './deuil.css';

type Onglet = 'parcours' | 'appels' | 'calendrier' | 'argent' | 'avis' | 'trace';

export default function DossierDeuil({ param }: { param?: string }) {
  if (!param || param === 'annuaire') return <ListeDeuils annuaire={param === 'annuaire'} />;
  return <Dossier id={param} />;
}

function Dossier({ id }: { id: string }) {
  const sb = createClient();
  const { aller } = useAdmin();
  const { data, err, indispo, charger } = useLecture<R>('deuil_dossier', { p_id: id });
  const [tentative, setTentative] = useState(false);
  const [onglet, setOnglet] = useState<Onglet>('parcours');
  const [lecture, setLecture] = useState<'' | 'recit' | 'guide'>('');
  // Demande de deuil d'avant L5 : l'équipe ouvre le dossier d'un geste (deuil_ouvrir), une seule fois
  useEffect(() => {
    if (data !== null || tentative || indispo) return;
    setTentative(true);
    sb.rpc('deuil_ouvrir', { p_demande: id }).then(({ error }) => { if (!error) charger(); });
  }, [data, tentative, indispo, sb, id, charger]);
  if (indispo) return <div className="ad-page"><Vide titre="Le dossier de deuil arrive avec la mise à jour de la base." texte="La demande reste suivie comme avant (permanence, relances, parcours)." /></div>;
  if (data === undefined || (data === null && !tentative)) return <div className="ad-page"><Chargement /></div>;
  // (deuil) La permanence décès, la présidence et l'équipe Solidarité qui ne suivent pas ce deuil voient son suivi (étape, appels,
  // prendre / confier), jamais le dossier ni la demande.
  if (!data) return (
    <div className="ad-page"><button className="lien ad-retour" onClick={() => aller('deuil' as never)}><Ico n="retour" /> Tous les deuils</button>
      <SuiviDeuil id={id} recharger={charger} sinon={<Vide titre="Dossier réservé" texte={err || 'Le dossier de deuil est ouvert à l’accompagnant et à la direction du pôle Solidarité ; les caisses à la trésorerie.'} icone="cadenas" />} /></div>
  );
  const equipe = data.role === 'equipe';
  const d = (data.dossier ?? {}) as R;
  const nom = d.defunt_nom || data.defunt_nom;
  const [libAvis, tonAvis] = STATUTS_AVIS[(data.avis?.statut ?? data.avis_statut) as string] ?? ['', ''];
  const onglets: [Onglet, string, number?][] = equipe ? [
    ['parcours', 'Parcours', (data.questions as R[]).filter((q) => q.coche).length],
    ['appels', 'Personnes à appeler', (data.appels as R[]).length], ['calendrier', 'Calendrier'], ['argent', 'Argent'], ['avis', 'Avis'], ['trace', 'Trace et papiers'],
  ] : [['argent', 'Argent']];
  const vue: Onglet = equipe ? onglet : 'argent';
  return (
    <div className="ad-page dl-dossier">
      <button className="lien ad-retour" onClick={() => aller('deuil' as never)}><Ico n="retour" /> Tous les deuils</button>
      <header className="ad-titre dl-tete">
        <div>
          <p className="lab">{data.numero} · Deuil · Pôle Solidarité{d.clos_le || data.clos_le ? ' · dossier clos' : ''}</p>
          <h1>{nom ? `Deuil de ${nom}` : 'Deuil : le nom reste à noter'}</h1>
          <div className="ad-fiche-pastilles">
            {libAvis && <span className={`pastille grande ${tonAvis}`}>Avis : {libAvis.toLowerCase()}</span>}
            {equipe && <span className={`pastille grande${data.capitaine ? '' : ' att'}`}>{data.capitaine ? `Capitaine : ${data.capitaine.nom}` : 'Capitaine à désigner'}</span>}
            {equipe && <span className="pastille grande">{data.accompagnant ? `Accompagnant : ${data.accompagnant.nom}` : 'Sans accompagnant'}</span>}
            {d.inhumation && <span className="pastille grande">{{ ici: 'Inhumation ici', pays: `Au pays${d.pays_lieu ? ` (${d.pays_lieu})` : ''}`, a_decider: 'Ici ou au pays : à décider' }[d.inhumation as string]}</span>}
          </div>
        </div>
        <div className="dl-tete-actions">
          {equipe && data.auteur?.telephone && <a className="btn o" href={`tel:${telNet(data.auteur.telephone)}`}><Ico n="tel" /> Appeler {String(data.auteur.nom).split(' ')[0]}</a>}
          {equipe && data.auteur?.telephone && whatsapp(data.auteur.telephone) && <a className="btn o" href={whatsapp(data.auteur.telephone)} target="_blank" rel="noopener noreferrer"><Ico n="whatsapp" /> WhatsApp</a>}
          <button type="button" className="btn o" onClick={() => setLecture('recit')}><Ico n="guide" /> Le récit</button>
          <button type="button" className="btn o" onClick={() => setLecture('guide')}><Ico n="guide" /> Voyage au pays</button>
          {equipe && <button type="button" className="btn o" onClick={() => aller('demandes' as never, data.demande_id)}><Ico n="dossier" /> La demande</button>}
        </div>
      </header>
      {err && <p className="erreur" role="alert">{err}</p>}
      <SuiviDeuil id={data.demande_id ?? id} recharger={charger} />
      {onglets.length > 1 && <Puces label="Parties du dossier" valeur={vue} changer={(v) => { setOnglet(v); window.scrollTo({ top: 0 }); }} options={onglets} />}
      <div className={`dl-mise${equipe ? ' avec-cote' : ''}`}>
        <div className="dl-principal">
          {vue === 'parcours' && <Parcours dossier={data} recharger={charger} ouvrir={(o) => setOnglet(o as Onglet)} blocs={{ decisions: <Capitaine dossier={data} recharger={charger} /> }} />}
          {vue === 'appels' && <Appels dossier={data} recharger={charger} />}
          {vue === 'calendrier' && <Calendrier dossier={data} recharger={charger} />}
          {vue === 'argent' && <Argent dossier={data} recharger={charger} />}
          {vue === 'avis' && <Avis dossier={data} recharger={charger} />}
          {vue === 'trace' && <Trace dossier={data} recharger={charger} />}
        </div>
        {equipe && (
          <aside className="dl-cote" aria-label="Capitaine et tâches">
            <Capitaine dossier={data} recharger={charger} compact />
            <Taches dossier={data} recharger={charger} />
          </aside>
        )}
      </div>
      <Feuille titre={lecture === 'guide' ? 'Préparer le voyage au pays' : 'Accompagner un deuil chez nous'} ouverte={!!lecture} fermer={() => setLecture('')} large>
        {lecture === 'recit' && <TexteRecit sections={RECIT} niveau={3} />}
        {lecture === 'guide' && <TexteRecit sections={GUIDE_VOYAGE} niveau={3} chapo="Pour ceux qui partent accompagner le défunt au pays, et pour leurs parents." />}
      </Feuille>
    </div>
  );
}

/** Le capitaine : un membre (cherché dans le répertoire), ou un nom et un téléphone s'il n'a pas de compte. */
function Capitaine({ dossier, recharger, compact }: { dossier: R; recharger: () => void; compact?: boolean }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<R[]>([]);
  const [nom, setNom] = useState(''); const [tel, setTel] = useState('');
  const c = dossier.capitaine as R | null;
  const regler = async (profil: string | null, n?: string, t?: string) => {
    { const et = telErreur(t); if (et) { toast(et, { type: 'err' }); return; } }
    const { error } = await sb.rpc('deuil_regler_capitaine', { p_dossier: dossier.id, p_profil: profil, p_nom: n ?? null, p_tel: t ?? null });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast(profil || n ? 'Capitaine désigné.' : 'Capitaine retiré.'); setOuvert(false); recharger();
  };
  const chercher = async (t: string) => {
    setQ(t);
    if (t.trim().length < 2) { setRes([]); return; }
    const { data } = await sb.rpc('repertoire', { p_recherche: t.trim(), p_limite: 8 });
    setRes((data as R[]) ?? []);
  };
  return (
    <section className={`panneau ad-pile dl-capitaine${compact ? ' compact' : ''}`} aria-labelledby={`dl-cap-${compact ? 'c' : 'p'}`}>
      <h2 id={`dl-cap-${compact ? 'c' : 'p'}`} className="ad-h2"><Ico n="equipe" /> Le capitaine</h2>
      {!compact && <p className="small">Une personne de la famille, mandatée pour faire les démarches : certificat de décès à l’hôpital et à la mairie, pompes funèbres, assurances, organisation générale. Elle voit ses tâches et les contacts utiles dans son espace.</p>}
      {c ? (
        <div className="dl-cap-qui"><b>{c.nom}</b><span>{c.compte ? 'Membre : voit ses tâches dans son espace' : 'Sans compte : suivi par téléphone'}{c.telephone ? ` · ${telLisible(c.telephone)}` : ''}</span>
          <span className="ad-barre">{c.telephone && <a className="btn o sm" href={`tel:${telNet(c.telephone)}`}><Ico n="tel" taille={20} /> Appeler</a>}<button type="button" className="lien" onClick={() => setOuvert(true)}>Changer</button></span></div>
      ) : <button type="button" className="btn sm" onClick={() => setOuvert(true)}>Désigner le capitaine</button>}
      <Feuille titre="Désigner le capitaine" ouverte={ouvert} fermer={() => setOuvert(false)}>
        <div className="ad-pile">
          {dossier.auteur && <button type="button" className="btn o" onClick={() => regler(dossier.auteur.id)}>C’est {dossier.auteur.nom}, qui a signalé le décès</button>}
          <label className="champ"><span>Chercher un membre par son nom</span><input className="input" type="search" value={q} onChange={(e) => chercher(e.target.value)} /></label>
          {res.length > 0 && <ul className="dl-annuaire-choix">{res.map((m) => <li key={m.id}><div><b>{m.prenom} {m.nom}</b><span>{[m.ville, m.village].filter(Boolean).join(' · ')}</span></div><button type="button" className="btn o sm" onClick={() => regler(m.id)}>Choisir</button></li>)}</ul>}
          <form className="ad-pile" onSubmit={(e) => { e.preventDefault(); regler(null, nom, tel); }}>
            <p className="lab">Ou, s’il n’a pas de compte</p>
            <label className="champ"><span>Son nom</span><input className="input" value={nom} maxLength={120} onChange={(e) => setNom(e.target.value)} /></label>
            <ChampTelephone label="Son téléphone" valeur={tel} autoComplete="off" onChange={setTel} />
            <button className="btn" disabled={nom.trim().length < 2}>Noter ce capitaine</button>
          </form>
          {c && <button type="button" className="lien danger" onClick={() => regler(null)}>Retirer le capitaine</button>}
        </div>
      </Feuille>
    </section>
  );
}

function Taches({ dossier, recharger }: { dossier: R; recharger: () => void }) {
  const sb = createClient();
  const [t, setT] = useState('');
  const taches = (dossier.taches as R[]) ?? [];
  const cocher = async (x: R) => {
    const { error } = await sb.rpc('deuil_tache_cocher', { p_tache: x.id, p_fait: !x.fait_le });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  const ajouter = async () => {
    const { error } = await sb.rpc('deuil_tache_ajouter', { p_dossier: dossier.id, p_titre: t, p_pour: 'capitaine' });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    setT(''); recharger();
  };
  const restent = taches.filter((x) => !x.fait_le).length;
  return (
    <section className="panneau ad-pile" aria-labelledby="dl-taches-t">
      <h2 id="dl-taches-t" className="ad-h2"><Ico n="taches" /> Tâches du capitaine <span className="ad-compte">{restent} à faire</span></h2>
      <ul className="dl-taches">
        {taches.map((x) => (
          <li key={x.id} className={x.fait_le ? 'faite' : ''}>
            <label><input type="checkbox" checked={!!x.fait_le} onChange={() => cocher(x)} />
              <span>{x.titre}{x.fait_le && <small>Fait{x.fait_par ? ` par ${x.fait_par}` : ''}</small>}{x.condition && !x.fait_le && <small>{x.condition === 'pays' ? 'Si au pays' : 'Si ici'}</small>}</span></label>
          </li>
        ))}
      </ul>
      <form className="dl-liste-ajout" onSubmit={(e) => { e.preventDefault(); ajouter(); }}>
        <label className="champ"><span>Nouvelle tâche pour le capitaine</span><input className="input" value={t} maxLength={200} onChange={(e) => setT(e.target.value)} /></label>
        <button className="btn o sm" disabled={t.trim().length < 3}>Ajouter</button>
      </form>
    </section>
  );
}
