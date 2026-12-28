'use client';
// Réglages › Période d'essai (V9 correctifs, décision du président 27/12, 22 h 20) : pendant l'essai, les contenus de
// démonstration (titres « Essai · ») sont visibles des membres connectés, avec l'étiquette « Démo » ; jamais sur le site
// public. Un seul interrupteur les masque tous d'un coup à l'ouverture. Réglage `demo_visible_membres` ('oui' / 'non'),
// changé par regler_demo_membres() (président et gouvernement, v9_demo_membres.sql).
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fonctionManquante, messageBase } from '@/lib/parcours';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Ico } from './outils';

export default function ReglageDemo() {
  const sb = createClient();
  const [oui, setOui] = useState<boolean | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [absent, setAbsent] = useState(false);
  useEffect(() => {
    sb.from('reglages').select('valeur').eq('cle', 'demo_visible_membres').maybeSingle()
      .then(({ data, error }) => { if (error) { setOui(true); return; } if (!data) setAbsent(true); setOui(((data as { valeur?: string } | null)?.valeur ?? 'oui') !== 'non'); });
  }, [sb]);
  const changer = async (v: boolean) => {
    if (!v && !(await confirmer({ question: 'Masquer toute la démonstration pour les membres ? Les activités et actualités « Démo » disparaissent de l’espace membre, et les inscriptions d’essai sont effacées.', oui: 'Masquer la démo' }))) return;
    setEnvoi(true);
    const { error } = await sb.rpc('regler_demo_membres', { p_oui: v });
    setEnvoi(false);
    if (error) { toast(fonctionManquante(error) ? 'Ce réglage arrive avec la mise à jour de la base.' : messageBase(error, 'Le réglage n’a pas été enregistré.'), { type: 'err' }); return; }
    setOui(v); toast(v ? 'La démonstration est visible des membres.' : 'La démonstration est masquée pour tous.');
  };
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Réglages</p><h1>Période d’essai</h1></div></header>
      <section className="panneau ad-pile">
        <h2 className="ad-h2">Démonstration visible des membres</h2>
        <p>Les activités et actualités d’essai (titres qui commencent par « Essai ») s’affichent dans l’espace membre avec l’étiquette <span className="etq-demo">Démo</span> : fil d’actualités, À la une, agenda, fiches d’activité. Les membres peuvent s’y inscrire pour essayer : rien à payer, aucune place réelle prise, rien dans les chiffres. Masquer la démo efface ces inscriptions d’essai.</p>
        <p className="muted">Jamais sur le site public, ni pour les visiteurs, ni dans les aperçus de partage. À l’ouverture de l’application, masquez tout d’un coup ici.</p>
        {absent && <p className="muted">Le réglage n’existe pas encore en base : il sera créé avec la mise à jour (valeur « visible » par défaut).</p>}
        {oui === null ? <p className="muted" role="status">Chargement…</p> : (
          <label className="moi-inter rg-inter">
            <span><b>{oui ? 'Démo visible des membres' : 'Démo masquée'}</b><small>{oui ? 'Les membres connectés voient les contenus « Démo ».' : 'Personne ne voit plus les contenus « Démo ».'}</small></span>
            <input type="checkbox" role="switch" checked={oui} disabled={envoi} onChange={(e) => changer(e.target.checked)} />
          </label>)}
        <p className="small"><Ico n="cadenas" taille={18} /> Réservé au président et au gouvernement.</p>
      </section>
    </div>
  );
}
