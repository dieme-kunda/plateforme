'use client';
// Avertissements doux sous une zone de saisie (coffre_pieces) : « ce numéro sera protégé dans le coffre », numéro de carte
// et montant de la dot (refusés par la base), détail de santé hors pôle Solidarité. Rien n'est bloqué ici : la base décide.
import { avisTexte } from '@/lib/coffre';

export function AvisTexte({ texte, sante, equipe }: { texte: string; sante?: boolean; equipe?: boolean }) {
  const a = avisTexte(texte, { sante, equipe });
  if (!a.length) return null;
  return (
    <div className="cf-avis" aria-live="polite">
      {a.map((x, i) => <p key={i} className={x.ton === 'err' ? 'erreur' : 'cf-info'} style={{ margin: 0 }}>{x.texte}</p>)}
    </div>
  );
}
