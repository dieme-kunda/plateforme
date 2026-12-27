'use client';
/** Moi : profil, ce que les autres voient, réglages, engagement, aide, déconnexion. */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Avatar, ChoixPhoto, PHOTOS_ACTIVES } from '@/components/famille/Photo';
import { messageErreur, type Fiche as FicheFamille } from '@/components/famille/commun';
import { fmtDate, carteValable } from '@/lib/donnees';
import { type Aller, initialesDe, type Lignee, Picto, type R, texteLignee, URGENCE, URGENCE_TEL } from './base';
import { Installer, Notifications } from './Accueil';
import { CompleterFiche } from './Famille';
import MesBesoins from '@/components/besoins/MesBesoins';

/** Une ligne de réglage, comme dans les paramètres d'un téléphone. */
function Ligne({ n, t, d, f, href }: { n: string; t: string; d?: string; f?: () => void; href?: string }) {
  const corps = <><Picto n={n} /><span><b>{t}</b>{d && <small>{d}</small>}</span><i aria-hidden="true">›</i></>;
  return <li>{href ? <a href={href}>{corps}</a> : <button type="button" onClick={f}>{corps}</button>}</li>;
}
function Inter({ choix, basculer, champ, t, d, off }: { choix: R; basculer: (c: string) => void; champ: string; t: string; d?: string; off?: boolean }) {
  return (
    <li><label className="moi-inter">
      <span><b>{t}</b>{d && <small>{d}</small>}</span>
      <input type="checkbox" role="switch" checked={!!choix[champ]} disabled={off} onChange={() => basculer(champ)} />
    </label></li>);
}

/* ================================================================ Moi : mon profil et mes réglages (comme dans une appli de banque) */
export function Moi({ p, lignee, aller, benevole, installEvt, sortir, recharger }: { p: R; lignee: Lignee | null; aller: Aller; benevole: boolean; installEvt: any; sortir: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const valide = carteValable(p);
  const [taille, setTaille] = useState<'normal' | 'grand'>('normal');
  useEffect(() => { setTaille(document.documentElement.dataset.texte === 'grand' ? 'grand' : 'normal'); }, []);
  const choisirTaille = (t: 'normal' | 'grand') => {
    setTaille(t);
    if (t === 'grand') document.documentElement.dataset.texte = 'grand'; else delete document.documentElement.dataset.texte;
    try { localStorage.setItem('dk-texte', t); } catch { /* rien */ }
  };
  // Ce que les autres voient : des interrupteurs, enregistrés tout de suite
  const [choix, setChoix] = useState<R>({});
  useEffect(() => { setChoix({ visible_annuaire: !!p.visible_annuaire, telephone_visible: !!p.telephone_visible, afficher_cote_mere: p.afficher_cote_mere !== false,
    consentement_poles_le: !!p.consentement_poles_le, consentement_image: !!p.consentement_image, consentement_nouvelles: !!p.consentement_nouvelles }); }, [p]);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const basculer = async (champ: string) => {
    const v = !choix[champ]; setChoix((c: R) => ({ ...c, [champ]: v })); setErr(''); setOk('');
    const valeur = champ === 'consentement_poles_le' ? (v ? new Date().toISOString() : null) : v;
    const { error } = await sb.from('profils').update({ [champ]: valeur }).eq('id', p.id);
    if (error) { setChoix((c: R) => ({ ...c, [champ]: !v })); setErr(messageErreur(error)); return; }
    setOk('C’est enregistré.'); await recharger();
  };
  const [donnees, setDonnees] = useState(false);
  // Ma photo : portée par ma fiche de personne (celle du fromager)
  const [moiP, setMoiP] = useState<{ id: string; photo?: string | null } | null>(null);
  const [photoOuverte, setPhotoOuverte] = useState(false);
  const chargerMoi = useCallback(() => { sb.rpc('ma_fiche_famille').then(({ data }) => { const m = (data as FicheFamille | null)?.moi; if (m) setMoiP({ id: m.id, photo: m.photo }); }); }, [sb]);
  useEffect(() => { chargerMoi(); }, [chargerMoi]);
  const telecharger = async () => {
    setDonnees(true);
    const [a, b, c] = await Promise.all([sb.from('profils').select('*').eq('id', p.id).maybeSingle(), sb.rpc('ma_fiche_famille'),
      sb.from('paiements').select('numero_recu,objet,montant,moyen,sens,created_at').eq('profil_id', p.id)]);
    const { charte_signature, carte_jeton, ...profil } = (a.data ?? {}) as R;
    const blob = new Blob([JSON.stringify({ exporte_le: new Date().toISOString(), profil, famille: b.data, paiements: c.data }, null, 2)], { type: 'application/json' });
    const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'mes-donnees-dieme-kunda.json'; l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 2000); setDonnees(false);
  };
  const lig = texteLignee(lignee) ?? (lignee?.kunda || 'Diémé Kunda');
  return (
    <div className="es-pile moi">
      <section className="moi-tete" aria-label="Mon profil">
        <button type="button" className="moi-avatar-b" disabled={!PHOTOS_ACTIVES} onClick={() => setPhotoOuverte(!photoOuverte)} aria-expanded={photoOuverte} aria-label={moiP?.photo ? 'Changer ma photo' : 'Ajouter ma photo'}>
          <Avatar className="moi-avatar" photo={moiP?.photo} initiales={initialesDe(p.prenom, p.nom)} />
          {PHOTOS_ACTIVES && <i aria-hidden="true">✎</i>}
        </button>
        <div>
          <h2>{p.prenom} {(p.nom ?? '').toUpperCase()}</h2>
          <p>N° {p.numero_membre} · {lig}</p>
          <span className={`pastille ${valide ? 'ok' : 'att'}`}>{valide && p.carte_valide_jusquau ? `Carte active jusqu’au ${fmtDate(p.carte_valide_jusquau, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Carte à activer'}</span>
        </div>
      </section>

      {PHOTOS_ACTIVES && (photoOuverte || (moiP && !moiP.photo)) && moiP && (
        <div className="panneau moi-photo">
          {!moiP.photo && <p style={{ margin: 0 }}>Ajoutez votre photo : la famille vous reconnaîtra dans le fromager et le répertoire. Seuls les membres la voient, jamais le site public.</p>}
          <ChoixPhoto personneId={moiP.id} actuelle={moiP.photo} onFini={() => { chargerMoi(); setPhotoOuverte(false); }} />
        </div>)}

      <CompleterFiche p={p} aller={aller} />

      <section aria-labelledby="moi-compte"><p className="es-lab" id="moi-compte">Mon compte</p>
        <ul className="moi-liste">
          <Ligne n="fiche" t="Mes informations" d="Coordonnées, situation, villages, ce que j’apporte" f={() => aller('fiche')} />
          <Ligne n="famille" t="Ma famille et mon fromager" f={() => aller('famille')} />
          <Ligne n="carte" t="Ma carte" d={valide ? 'Prête à présenter' : 'À activer'} f={() => aller('carte')} />
          <Ligne n="paiements" t="Mes paiements et mes reçus" f={() => aller('paiements')} />
        </ul>
      </section>

      <section aria-labelledby="moi-besoins"><p className="es-lab" id="moi-besoins">Être aidé</p>
        <div className="panneau"><MesBesoins /></div>
      </section>

      <section aria-labelledby="moi-voient"><p className="es-lab" id="moi-voient">Ce que les autres voient</p>
        <ul className="moi-liste">
          <Inter choix={choix} basculer={basculer} champ="visible_annuaire" t="Apparaître dans le répertoire" d="Les porteurs de la carte peuvent vous retrouver" />
          <Inter choix={choix} basculer={basculer} champ="telephone_visible" t="Montrer mon téléphone" d={p.telephone ? 'Dans le répertoire, aux porteurs de la carte' : 'Ajoutez d’abord votre téléphone dans « Mes informations »'} off={!p.telephone} />
          {lignee?.cote_mere && <Inter choix={choix} basculer={basculer} champ="afficher_cote_mere" t={`Afficher mon côté mère (Assempoul ${lignee.cote_mere})`} d="Sur ma carte et dans le répertoire" />}
          <Inter choix={choix} basculer={basculer} champ="consentement_poles_le" t="Partager ma fiche avec les pôles" d="Pour que la maison aide mieux votre famille ; les noms ne sont vus que du responsable et de l’adjoint" />
          <Inter choix={choix} basculer={basculer} champ="consentement_image" t="Photos et vidéos de la maison" d="J’accepte d’apparaître sur les photos des événements" />
          <Inter choix={choix} basculer={basculer} champ="consentement_nouvelles" t="Nouvelles par e-mail" />
        </ul>
        {ok && <p className="succes" role="status">{ok}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
      </section>

      <section aria-labelledby="moi-reglages"><p className="es-lab" id="moi-reglages">Réglages</p>
        <ul className="moi-liste">
          <li><div className="moi-taille"><span><b>Taille du texte</b><small>« Grand » écrit tout plus gros, sur ce téléphone</small></span>
            <div className="puces" role="group" aria-label="Taille du texte">
              <button type="button" className="puce-choix" aria-pressed={taille === 'normal'} onClick={() => choisirTaille('normal')}>Normal</button>
              <button type="button" className="puce-choix" aria-pressed={taille === 'grand'} onClick={() => choisirTaille('grand')} style={{ fontSize: 21 }}>Grand</button>
            </div></div></li>
          <Ligne n="cadenas" t={p.mot_de_passe_le ? 'Changer mon mot de passe' : 'Créer mon mot de passe'} href="/mot-de-passe" />
          <li><button type="button" onClick={telecharger} disabled={donnees}><Picto n="fiche" /><span><b>Télécharger mes données</b><small>Tout ce que la maison garde sur vous, dans un fichier</small></span><i aria-hidden="true">›</i></button></li>
        </ul>
        <div className="moi-blocs"><Notifications toujours /><Installer evt={installEvt} toujours /></div>
      </section>

      {benevole && (
        <section aria-labelledby="moi-engage"><p className="es-lab" id="moi-engage">Mon engagement</p>
          <ul className="moi-liste"><Ligne n="benevole" t="Espace bénévole" d="Mon rôle, mes disponibilités, mes pôles" f={() => aller('benevole')} /></ul>
        </section>)}

      <section aria-labelledby="moi-aide"><p className="es-lab" id="moi-aide">Aide</p>
        <ul className="moi-liste">
          <Ligne n="aide" t="Questions fréquentes" f={() => aller('aide')} />
          <Ligne n="accompagne" t="Comment la maison accompagne" f={() => aller('accompagne')} />
          <li><a href={URGENCE_TEL} className="moi-urgence"><Picto n="aide" /><span><b>Décès, hospitalisation</b><small>Appeler la maison : {URGENCE}</small></span><i aria-hidden="true">›</i></a></li>
        </ul>
        <p className="muted small" style={{ margin: '12px 0 0' }}>Pour faire effacer votre compte, écrivez à contactdiemekunda@gmail.com.</p>
      </section>

      <button type="button" className="btn o plein moi-sortir" onClick={sortir}>Se déconnecter</button>
    </div>
  );
}
