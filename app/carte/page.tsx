'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import QR from '@/components/QR';
import { carteDepuisProfil, ecrireCarte, effacerCarte, enregistrerSW, lireCarte, type BilletCache, type CarteCache } from './cache';
import '../espace.css';

const FORMULE: Record<string, string> = { carte_seule: 'Carte d’adhérent', cotisant: 'Cotisant', senior: 'Cotisant senior' };
const jourParis = (d: Date | string) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(d));
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...o }).format(new Date(d));

export default function PresenterMaCarte() {
  const [carte, setCarte] = useState<CarteCache | null>(null);
  const [etat, setEtat] = useState<'chargement' | 'ok' | 'aucune' | 'pas-membre'>('chargement');
  const [vue, setVue] = useState<string>('carte'); // 'carte' ou le slug d'un billet
  const [enLigne, setEnLigne] = useState(true);
  const [eveil, setEveil] = useState(false);

  // 1. Carte en cache tout de suite, puis mise à jour par le réseau si possible
  useEffect(() => {
    setEnLigne(navigator.onLine);
    enregistrerSW();
    const enCache = lireCarte();
    const demande = new URLSearchParams(location.search).get('billet');
    const choisirVue = (c: CarteCache | null) => {
      const b = (c?.billets ?? []);
      if (demande && b.some((x) => x.slug === demande)) return setVue(demande);
      const aujourdhui = b.find((x) => jourParis(x.debut) === jourParis(new Date()));
      if (aujourdhui) setVue(aujourdhui.slug);
    };
    if (enCache?.jeton) { setCarte(enCache); setEtat('ok'); choisirVue(enCache); }

    (async () => {
      try {
        const sb = createClient();
        const { data: s } = await sb.auth.getSession();
        const uid = s.session?.user.id;
        if (!uid) { if (!enCache?.jeton) setEtat('aucune'); return; }
        const { data: p, error } = await sb.from('profils').select('prenom,nom,numero_membre,formule,statut,carte_valide_jusquau,carte_jeton').eq('id', uid).single();
        if (error || !p) { if (!enCache?.jeton) setEtat('aucune'); return; }
        if (!p.numero_membre) { effacerCarte(); setEtat('pas-membre'); return; }
        const { data: ins } = await sb.from('inscriptions').select('code, evenements(slug,titre,debut,lieu,statut)').eq('profil_id', uid).is('annulee_le', null);
        const limite = Date.now() - 12 * 3600e3;
        const billets: BilletCache[] = (ins ?? [])
          .map((i: any) => ({ code: i.code, ...(Array.isArray(i.evenements) ? i.evenements[0] : i.evenements) }))
          .filter((b: any) => b.slug && b.statut !== 'annule' && new Date(b.debut).getTime() >= limite)
          .sort((a: any, b: any) => +new Date(a.debut) - +new Date(b.debut))
          .slice(0, 3);
        // Lignée « Diémé Kunda · Assempoul X » (si la personne l'accepte), gardée pour le hors-ligne
        const { data: l } = await sb.rpc('ma_lignee');
        const lg = l as { kunda?: string; cote_mere?: string | null; afficher_cote_mere?: boolean } | null;
        const lignee = lg ? (lg.cote_mere && lg.afficher_cote_mere !== false ? `${lg.kunda || 'Diémé Kunda'} · Assempoul ${lg.cote_mere}` : null) : enCache?.lignee ?? null;
        const neuve = { ...carteDepuisProfil(p), billets, lignee };
        ecrireCarte(neuve);
        setCarte(lireCarte() ?? neuve); setEtat('ok');
        if (!enCache?.jeton) choisirVue(neuve);
      } catch {
        if (!enCache?.jeton) setEtat('aucune');
      }
    })();

    const on = () => setEnLigne(true), off = () => setEnLigne(false);
    addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);

  // 2. Écran maintenu allumé tant que la carte est affichée
  useEffect(() => {
    let verrou: WakeLockSentinel | null = null;
    let fini = false;
    const demander = async () => {
      try {
        if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
        verrou = await navigator.wakeLock.request('screen');
        if (fini) { verrou.release().catch(() => {}); return; }
        setEveil(true);
        verrou.addEventListener('release', () => setEveil(false));
      } catch { setEveil(false); }
    };
    const visible = () => { if (document.visibilityState === 'visible') demander(); };
    demander();
    document.addEventListener('visibilitychange', visible);
    return () => { fini = true; document.removeEventListener('visibilitychange', visible); verrou?.release().catch(() => {}); };
  }, []);

  const retour = () => {
    if (document.referrer && document.referrer.startsWith(location.origin) && history.length > 1) history.back();
    else location.href = '/espace';
  };

  const billet = carte?.billets?.find((b) => b.slug === vue);
  // Même règle que la base : 15 jours de grâce après l'échéance
  const expiree = !!carte?.valide_jusquau && new Date(carte.valide_jusquau).getTime() + 16 * 864e5 < Date.now();
  const active = carte?.statut === 'active' && !expiree;
  const valeur = billet ? billet.code : carte?.jeton ? `https://diemekunda.com/verif/${carte.jeton}` : '';

  return (
    <main className="pc">
      <div className="pc-haut">
        <button type="button" onClick={retour}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Retour</button>
        <span className="pc-marque"><img src="/img/monogramme.png" alt="" />Diémé Kunda</span>
      </div>

      {etat === 'chargement' && <div className="pc-corps"><p style={{ fontSize: 21 }}>Ouverture de votre carte…</p></div>}

      {etat === 'pas-membre' && (
        <div className="pc-corps" style={{ maxWidth: 520, margin: '0 auto' }}>
          <h1 style={{ fontSize: 34 }}>Vous n’avez pas encore de carte</h1>
          <p style={{ fontSize: 20, margin: 0 }}>Votre carte de membre se demande quand vous êtes prêt : vous lisez le Décalogue, vous signez la charte, puis vous présentez votre famille.</p>
          <a className="btn xl cr" href="/bienvenue">Obtenir ma carte de membre</a>
        </div>
      )}
      {etat === 'aucune' && (
        <div className="pc-corps" style={{ maxWidth: 520, margin: '0 auto' }}>
          <h1 style={{ fontSize: 34 }}>Votre carte n’est pas encore sur ce téléphone</h1>
          <p style={{ fontSize: 20, margin: 0 }}>Connectez-vous une première fois avec du réseau : ensuite, votre carte restera disponible ici, même sans internet.</p>
          <a className="btn xl cr" href="/connexion?suite=/carte">Me connecter</a>
        </div>
      )}

      {etat === 'ok' && carte && (
        <div className="pc-corps">
          {!!carte.billets?.length && (
            <div className="pc-bascule" role="group" aria-label="Que montrer ?">
              <button type="button" aria-pressed={vue === 'carte'} onClick={() => setVue('carte')}>Ma carte</button>
              {carte.billets.map((b) => (
                <button type="button" key={b.slug} aria-pressed={vue === b.slug} onClick={() => setVue(b.slug)}>
                  Billet · {fmt(b.debut, { day: 'numeric', month: 'short' })}</button>))}
            </div>
          )}

          <div className="pc-qr" key={vue}>
            {valeur && <QR valeur={valeur} taille={320} alt={billet ? `QR du billet ${billet.code}` : 'QR de vérification de ma carte'} />}
          </div>

          <div className="pc-nom">{[carte.prenom, carte.nom].filter(Boolean).join(' ')}</div>
          {carte.lignee && !billet && <p className="pc-valid" style={{ margin: 0 }}>{carte.lignee}</p>}
          {billet ? (
            <>
              <div className="pc-num">BILLET {billet.code}</div>
              <span className="pc-statut ok">{billet.titre}</span>
              <p className="pc-valid">{fmt(billet.debut, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}{billet.lieu ? ` · ${billet.lieu}` : ''}</p>
            </>
          ) : (
            <>
              <div className="pc-num">{carte.numero}</div>
              <span className={`pc-statut ${active ? 'ok' : 'non'}`}>
                {active ? `Carte active · ${FORMULE[carte.formule || 'carte_seule']}` : expiree ? 'Carte expirée' : 'En attente de paiement'}</span>
              {carte.valide_jusquau && <p className="pc-valid">Valable jusqu’au {fmt(carte.valide_jusquau, { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
            </>
          )}
        </div>
      )}

      {etat === 'ok' && (
        <div className="pc-pied">
          <span className={`pc-badge ${enLigne ? '' : 'hors'}`}><i />{enLigne ? 'Disponible même sans réseau' : 'Sans réseau : carte enregistrée sur ce téléphone'}</span>
          <p>Montrez cet écran à l’entrée. <b>Montez la luminosité</b> si on vous le demande.</p>
          {eveil && <p style={{ color: 'var(--sable)', fontSize: 18 }}>L’écran reste allumé tant que la carte est affichée.</p>}
        </div>
      )}
    </main>
  );
}
