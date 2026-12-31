// La carte d'accord santé (tuiles de santé) : son texte vient du catalogue. Sans accord, rien n'est demandé ni envoyé.
import TexteSur from './TexteSur';

export default function CarteAccordSante({ texte, bouton, accorde, changer }: { texte: string; bouton?: string | null; accorde: boolean; changer: (v: boolean) => void }) {
  return (
    <div className="mt-carte" data-accord-sante>
      <p className="mt-lab">Votre accord</p>
      <TexteSur texte={texte} />
      <label className="mt-coche" style={{ borderTop: 0 }}>
        <input type="checkbox" checked={accorde} onChange={(e) => changer(e.target.checked)} />
        <b>{bouton || 'Je suis d’accord'}</b>
      </label>
    </div>
  );
}
