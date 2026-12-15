'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { DECALOGUE, ENGAGEMENT, RUPTURES } from '@/lib/charte';
import Signature from '@/components/Signature';
import CarteMembre from '@/components/CarteMembre';
import EnTete from '@/components/EnTete';
import '../espace.css';

type Profil = Record<string, any>;
const ETAPES = ['La charte', 'Ma fiche famille', 'Ma participation', 'Ma carte'];

export default function Bienvenue() {
  const sb = createClient();
  const router = useRouter();
  const [p, setP] = useState<Profil | null>(null);
  const [etape, setEtape] = useState(0);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [rgpd, setRgpd] = useState(false);
  const onSig = useCallback((d: string | null) => setSig(d), []);

  const charger = useCallback(async () => {
    const { data } = await sb.from('profils').select('*').single();
    if (!data) return;
    setP(data);
    const modifier = new URLSearchParams(location.search).has('modifier');
    setEtape(!data.charte_signee_le ? 0 : (!data.fiche_complete || modifier) ? 1 : !data.formule_souhaitee ? 2 : 3);
    if (modifier && data.fiche_complete) history.replaceState(null, '', '/bienvenue');
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const maj = (k: string, v: any) => setP((x) => ({ ...x, [k]: v }));

  const signer = async () => {
    setErr('');
    if (!rgpd) return setErr('Cochez l’accord sur vos données pour continuer.');
    if (!sig) return setErr('Signez dans le cadre avec le doigt ou la souris.');
    setEnvoi(true);
    await sb.from('profils').update({ consentement_rgpd: true }).eq('id', p!.id);
    const { error } = await sb.rpc('signer_charte', { signature: sig });
    setEnvoi(false);
    if (error) return setErr(error.message);
    await charger();
  };

  const enregistrerFiche = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    const manque = [['prenom', 'votre prénom'], ['nom', 'votre nom'], ['telephone', 'votre téléphone'], ['ville', 'votre ville'], ['lien', 'votre lien avec la maison']].find(([k]) => !String(p?.[k] ?? '').trim());
    if (manque) return setErr(`Il manque ${manque[1]}.`);
    if (p!.lien === 'ami' && !String(p!.parrain ?? '').trim()) return setErr('Un ami de la maison indique qui le présente.');
    setEnvoi(true);
    const champs = ['prenom', 'nom', 'date_naissance', 'telephone', 'ville', 'pays', 'village', 'lien', 'parrain', 'pere', 'mere', 'annee_arrivee_parents', 'conjoint', 'enfants', 'fratrie', 'langues', 'competences', 'disponibilites', 'apport', 'consentement_image', 'visible_annuaire', 'consentement_nouvelles'];
    const maj: Profil = { fiche_complete: true };
    champs.forEach((k) => { maj[k] = p![k] === '' ? null : p![k]; });
    if (maj.annee_arrivee_parents) maj.annee_arrivee_parents = parseInt(maj.annee_arrivee_parents, 10) || null;
    const { error } = await sb.from('profils').update(maj).eq('id', p!.id);
    setEnvoi(false);
    if (error) return setErr(error.message);
    await charger();
  };

  const choisir = async () => {
    setErr('');
    if (!p?.formule_souhaitee) return setErr('Choisissez votre participation.');
    if (p.formule_souhaitee === 'senior' && !p.declare_senior) return setErr('Cochez la case « plus de 60 ans et à la retraite ».');
    setEnvoi(true);
    const { error } = await sb.from('profils').update({ formule_souhaitee: p.formule_souhaitee, declare_senior: p.formule_souhaitee === 'senior' }).eq('id', p.id);
    setEnvoi(false);
    if (error) return setErr(error.message);
    await charger();
  };

  if (!p) return <><EnTete /><main className="w app-corps"><p className="muted">Chargement…</p></main></>;
  return (
    <>
      <EnTete prenom={p.prenom} />
      <main className="w app-corps" style={{ maxWidth: 860 }}>
        <div className="pas-a-pas">{ETAPES.map((e, k) => <span key={e} className={k < etape ? 'fait' : k === etape ? 'ici' : ''}>{k + 1}. {e}</span>)}</div>

        {etape === 0 && (
          <div style={{ display: 'grid', gap: 22 }}>
            <h1 style={{ fontSize: 'clamp(34px,5vw,50px)' }}>Kasumay. On commence par la charte.</h1>
            <p className="muted" style={{ margin: 0 }}>Chaque membre lit et signe la charte le jour où il entre. Rien ne s’ouvre avant.</p>
            <div className="charte-texte">
              <p className="lab">Le Décalogue</p>
              <ol>{DECALOGUE.map(([a, b]) => <li key={a}><b>{a}</b> {b}</li>)}</ol>
              <p className="lab" style={{ marginTop: 18 }}>Mon engagement</p><p>{ENGAGEMENT}</p>
              <p className="lab">Ce qui met fin à l’appartenance</p><ul>{RUPTURES.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
            <label className="coche"><input type="checkbox" checked={rgpd} onChange={(e) => setRgpd(e.target.checked)} />
              <span>J’accepte que Diémé Kunda conserve les informations de ma fiche pour gérer mon adhésion et m’accompagner. Elles ne sont jamais vendues ni transmises, et je peux les modifier ou les supprimer à tout moment.</span></label>
            <div><p className="lab">Ma signature</p><Signature onChange={onSig} /></div>
            <p className="erreur" role="alert">{err}</p>
            <button className="btn" onClick={signer} disabled={envoi} style={{ justifySelf: 'start' }}>{envoi ? 'Enregistrement…' : 'Je signe la charte'}</button>
          </div>
        )}

        {etape === 1 && (
          <form onSubmit={enregistrerFiche} style={{ display: 'grid', gap: 18 }} noValidate>
            <h1 style={{ fontSize: 'clamp(34px,5vw,50px)' }}>Ma fiche famille</h1>
            <p className="muted" style={{ margin: 0 }}>Charte signée : votre numéro de membre est <b>{p.numero_membre}</b>. Ces informations permettent de vous accueillir, de vous retrouver dans le registre des familles et de vous accompagner. Aucun champ ne porte sur la religion.</p>
            <div className="grille2">
              <Champ l="Prénom *" k="prenom" p={p} maj={maj} auto="given-name" />
              <Champ l="Nom *" k="nom" p={p} maj={maj} auto="family-name" />
              <Champ l="Téléphone *" k="telephone" p={p} maj={maj} type="tel" auto="tel" />
              <Champ l="Date de naissance" k="date_naissance" p={p} maj={maj} type="date" />
              <Champ l="Ville de résidence *" k="ville" p={p} maj={maj} auto="address-level2" />
              <Champ l="Pays" k="pays" p={p} maj={maj} />
            </div>
            <label className="champ"><span>Mon lien avec la maison *</span>
              <select className="input" value={p.lien ?? ''} onChange={(e) => maj('lien', e.target.value)}>
                <option value="">Choisir…</option><option value="pere">Diémé par le père</option><option value="mere_asseumpoul">Diémé par la mère (asseumpoul)</option>
                <option value="mariage">Par le mariage</option><option value="ami">Ami de la maison</option></select></label>
            {p.lien === 'ami' && <Champ l="Qui vous présente ? *" k="parrain" p={p} maj={maj} aide="Cette personne confirmera depuis son espace." />}
            <div className="grille2">
              <Champ l="Nom du père" k="pere" p={p} maj={maj} />
              <Champ l="Nom de la mère" k="mere" p={p} maj={maj} />
              <Champ l="Village d’origine" k="village" p={p} maj={maj} />
              <Champ l="Année d’arrivée des parents en France" k="annee_arrivee_parents" p={p} maj={maj} type="number" />
              <Champ l="Conjoint" k="conjoint" p={p} maj={maj} />
              <Champ l="Langues parlées" k="langues" p={p} maj={maj} aide="Par exemple : joola, wolof, français" />
            </div>
            <Champ l="Enfants (prénoms et années de naissance)" k="enfants" p={p} maj={maj} zone />
            <Champ l="Frères et sœurs" k="fratrie" p={p} maj={maj} zone />
            <Champ l="Mes compétences, mon métier" k="competences" p={p} maj={maj} zone />
            <div className="grille2">
              <Champ l="Mes disponibilités" k="disponibilites" p={p} maj={maj} aide="Soirs, week-ends, vacances…" />
              <Champ l="Ce que je peux apporter" k="apport" p={p} maj={maj} aide="Du temps, un réseau, du matériel…" />
            </div>
            <fieldset className="panneau" style={{ display: 'grid', gap: 12 }}><legend className="lab">Mes choix (jamais cochés d’avance)</legend>
              <label className="coche"><input type="checkbox" checked={!!p.visible_annuaire} onChange={(e) => maj('visible_annuaire', e.target.checked)} /><span>Apparaître dans l’annuaire des membres</span></label>
              <label className="coche"><input type="checkbox" checked={!!p.consentement_image} onChange={(e) => maj('consentement_image', e.target.checked)} /><span>Accepter d’apparaître sur les photos et vidéos de la maison</span></label>
              <label className="coche"><input type="checkbox" checked={!!p.consentement_nouvelles} onChange={(e) => maj('consentement_nouvelles', e.target.checked)} /><span>Recevoir les nouvelles de la maison par e-mail</span></label>
            </fieldset>
            <p className="erreur" role="alert">{err}</p>
            <button className="btn" disabled={envoi} style={{ justifySelf: 'start' }}>{envoi ? 'Enregistrement…' : 'Enregistrer ma fiche'}</button>
          </form>
        )}

        {etape === 2 && (
          <div style={{ display: 'grid', gap: 18 }}>
            <h1 style={{ fontSize: 'clamp(34px,5vw,50px)' }}>Ma participation</h1>
            <p className="muted" style={{ margin: 0 }}>La carte d’adhésion (30 € par an) ouvre les services. La cotisation est facultative : elle rend les services accessibles à 3 ou 5 €, pour vous et vos enfants mineurs.</p>
            <div className="choix" role="radiogroup">
              {[['carte_seule', 'Carte seule', '30 € par an', 'Les services au prix plein : 10 € la sortie, 10 € le cours du soir.'],
                ['cotisant', 'Carte et cotisation mensuelle', '30 € par an + 30 € par mois', 'Sortie à 5 €, cours du soir à 3 €, pour vous et vos enfants mineurs.'],
                ['senior', 'Carte et cotisation senior', '30 € par an + 10 € par mois', 'Pour les parents de plus de 60 ans à la retraite : les mêmes prix réduits.']].map(([v, t, px, d]) => (
                <label key={v}><input type="radio" name="formule" checked={p.formule_souhaitee === v} onChange={() => maj('formule_souhaitee', v)} />
                  <span><b style={{ font: '900 20px var(--titre)' }}>{t}</b><br /><span className="small">{d}</span></span><b style={{ font: '600 17px var(--cond)', color: 'var(--bronze)', textAlign: 'right' }}>{px}</b></label>))}
            </div>
            {p.formule_souhaitee === 'senior' && <label className="coche"><input type="checkbox" checked={!!p.declare_senior} onChange={(e) => maj('declare_senior', e.target.checked)} /><span>J’ai plus de 60 ans et je suis à la retraite. Aucun justificatif n’est demandé, la parole suffit.</span></label>}
            <p className="small" style={{ margin: 0 }}>Pour devenir intervenant, bénévole ou rejoindre un pôle, une candidature séparée vous attend dans votre espace.</p>
            <p className="erreur" role="alert">{err}</p>
            <button className="btn" onClick={choisir} disabled={envoi} style={{ justifySelf: 'start' }}>{envoi ? 'Enregistrement…' : 'Valider mon choix'}</button>
          </div>
        )}

        {etape === 3 && (
          <div style={{ display: 'grid', gap: 22 }}>
            <h1 style={{ fontSize: 'clamp(34px,5vw,50px)' }}>{p.statut === 'active' ? 'Votre carte est active' : 'Votre carte vous attend'}</h1>
            <CarteMembre c={{ prenom: p.prenom, nom: p.nom, numero: p.numero_membre, formule: p.formule, statut: p.statut, valide_jusquau: p.carte_valide_jusquau, jeton: p.carte_jeton }} />
            {p.statut !== 'active' && (
              <div className="panneau" style={{ display: 'grid', gap: 10 }}>
                <p className="lab">Pour activer votre carte</p>
                <p style={{ margin: 0 }}><b>Au forum du 10 janvier :</b> réglez en espèces à l’accueil. Vous recevez un reçu numéroté et la carte s’active sur-le-champ.</p>
                <p style={{ margin: 0 }}><b>En ligne :</b> le paiement par carte bancaire et par prélèvement ouvre bientôt. Vous serez prévenu ici.</p>
              </div>)}
            <button className="btn" style={{ justifySelf: 'start' }} onClick={() => router.push('/espace')}>Aller à mon espace</button>
          </div>
        )}
      </main>
    </>
  );
}

function Champ({ l, k, p, maj, type = 'text', auto, aide, zone }: { l: string; k: string; p: Profil; maj: (k: string, v: any) => void; type?: string; auto?: string; aide?: string; zone?: boolean }) {
  return (
    <label className="champ"><span>{l}</span>
      {zone ? <textarea className="input" value={p[k] ?? ''} onChange={(e) => maj(k, e.target.value)} />
        : <input className="input" type={type} autoComplete={auto} value={p[k] ?? ''} onChange={(e) => maj(k, e.target.value)} />}
      {aide && <small>{aide}</small>}</label>
  );
}
