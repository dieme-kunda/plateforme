'use client';
/** Fiche de présentation d'une personne de l'organigramme : photo, places, mission, ce qu'elle fait, qualités, un mot. */
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Avatar, erreurOrg, Ico, type Personne } from './commun';
import { ecrireA } from './Organigramme';

export function FichePersonne({ cle, retour }: { cle: string; retour: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [p, setP] = useState<Personne | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    sb.rpc('organigramme_personne', { p_cle: cle }).then(({ data, error }) => {
      if (error) setErr(/introuvable/i.test(error.message) ? 'Cette personne n’apparaît pas, ou plus, dans l’organigramme.' : erreurOrg(error));
      else setP(data as Personne);
    });
  }, [sb, cle]);
  useEffect(() => { if (p) document.title = `${p.nom} — Organigramme — Diémé Kunda`; }, [p]);

  const elle = p?.feminin;
  return (
    <article className="org-fiche" aria-labelledby="org-fiche-nom">
      <button type="button" className="org-retour" onClick={retour}><Ico n="retour" />Organigramme</button>
      {err ? <div className="org-vide" role="alert"><p>{err}</p></div> : !p ? (
        <div className="org-squel" role="status" aria-label="Chargement de la fiche"><div /><div /></div>
      ) : (
        <>
          <header className="org-f-tete">
            <Avatar p={p} taille="xl" />
            <h1 id="org-fiche-nom">{p.nom}</h1>
            <div className="org-f-places">
              {(p.places ?? []).map((x, i) => (
                <span key={i} className={`org-place${x.type === 'bureau' ? ' bureau' : ''}`}>
                  {x.libelle}{x.pole ? (/du pôle$/.test(x.libelle) ? ` ${x.pole}` : `, ${x.pole}`) : ''}{x.instance ? `, ${x.instance}` : ''}</span>))}
            </div>
            {p.mission && <p className="org-f-mission">{p.mission}</p>}
          </header>

          <div className="org-f-actions">
            {p.ecrire && <button type="button" className="o-btn" onClick={() => ecrireA(p)}><Ico n="bulle" />Écrire</button>}
            {p.moi && <button type="button" className="o-btn contour" onClick={() => { location.hash = '#organigramme/moi'; }}><Ico n="crayon" />Modifier ma présentation</button>}
          </div>
          {p.sans_compte && <p className="org-note">{p.prenom || p.nom} n’a pas encore de compte dans l’application : vous pourrez lui écrire dès son arrivée.</p>}

          {p.avocate && (
            <section className="org-avocate" aria-labelledby="org-avocate-t">
              <h2 id="org-avocate-t"><Ico n="balance" /> L’avocate de l’organisation</h2>
              <p>Pour être défendu, divorcer, faire valoir vos droits ou faire relire un contrat, prenez rendez-vous avec elle depuis le pôle Juridique. Elle facture directement sa prestation ; l’organisation ne touche rien.</p>
              <button type="button" className="o-lien" onClick={() => { location.hash = '#demandes/juridique'; }}>Voir sa carte et prendre rendez-vous<Ico n="chevron" /></button>
            </section>)}

          {p.texte ? (
            <section className="org-bloc" aria-labelledby="org-quoi-t">
              <h2 id="org-quoi-t">Ce {elle ? 'qu’elle' : 'qu’il'} fait</h2>
              <p>{p.texte}</p>
            </section>
          ) : (
            <section className="org-bloc"><p className="muted">{p.moi ? 'Vous n’avez pas encore écrit votre présentation.' : `${p.prenom || 'Cette personne'} n’a pas encore écrit sa présentation.`}</p>
              {p.moi && <button type="button" className="o-btn petit" style={{ justifySelf: 'start' }} onClick={() => { location.hash = '#organigramme/moi'; }}>Écrire ma présentation</button>}</section>
          )}

          {p.qualites?.length > 0 && (
            <section className="org-bloc" aria-labelledby="org-qual-t">
              <h2 id="org-qual-t">Ses qualités et compétences</h2>
              <ul className="org-qualites">{p.qualites.map((q) => <li key={q}>{q}</li>)}</ul>
            </section>)}

          {p.mot && (
            <section className="org-bloc" aria-labelledby="org-mot-t">
              <h2 id="org-mot-t">Un mot {elle ? 'd’elle' : 'de lui'}</h2>
              <p className="org-mot">{p.mot}</p>
            </section>)}

          <p className="muted" style={{ fontSize: 'var(--t-meta)' }}>Aucune coordonnée n’est affichée dans l’organigramme. Pour joindre une personne, utilisez « Écrire ».</p>
        </>
      )}
    </article>
  );
}
