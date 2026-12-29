'use client';
// Avertissements doux sous une zone de saisie (coffre_pieces) : « ce numéro sera protégé dans le coffre », numéro de carte
// et montant de la dot (refusés par la base) SURLIGNÉS dans le texte, détail de santé hors pôle Solidarité, numéro coupé.
// Rien n'est bloqué ici : la base décide. L'avertissement disparaît dès que le texte est corrigé.
import { avisTexte } from '@/lib/coffre';

/** Le passage en cause, surligné, avec un peu de texte autour. */
function Extrait({ texte, passage }: { texte: string; passage: string }) {
  const i = texte.indexOf(passage);
  if (i < 0) return <> En cause : <mark className="cf-mark">{passage}</mark></>;
  const avant = texte.slice(Math.max(0, i - 30), i), apres = texte.slice(i + passage.length, i + passage.length + 30);
  return <> En cause : « {i > 30 ? '…' : ''}{avant}<mark className="cf-mark">{passage}</mark>{apres}{i + passage.length + 30 < texte.length ? '…' : ''} »</>;
}

export function AvisTexte({ texte, sante, equipe, libre }: { texte: string; sante?: boolean; equipe?: boolean; libre?: boolean }) {
  const a = avisTexte(texte, { sante, equipe, libre });
  if (!a.length) return null;
  return (
    <div className="cf-avis" aria-live="polite">
      {a.map((x, i) => <p key={i} className={x.ton === 'err' ? 'erreur' : 'cf-info'} style={{ margin: 0 }}>{x.texte}{x.passage ? <Extrait texte={texte} passage={x.passage} /> : null}</p>)}
    </div>
  );
}
