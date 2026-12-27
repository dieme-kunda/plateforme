// Visuel de marque d'une carte SANS photo (V9 correctifs, demande du président 27/12, 22 h 32) : typographique, généré
// par le code, aux couleurs de Diémé Kunda (nuit, sable, couleur du pôle, monogramme DK, Fraunces). Ce n'est ni une
// photo ni une illustration : la règle « images réelles » reste entière ; une vraie photo passe toujours avant.
export default function VisuelMarque({ pole, couleur, date, demo }: { pole?: string | null; couleur?: string | null; date?: string | null; demo?: boolean }) {
  return (
    <div className="vm" style={{ ['--vm-pole' as string]: couleur || '#A9824F' }} aria-hidden="true">
      <span className="vm-bande" />
      <img className="vm-mono" src="/img/monogramme-192.webp" alt="" width={72} height={72} loading="lazy" decoding="async" />
      <span className="vm-nom">Diémé Kunda</span>
      {pole && <span className="vm-pole">{pole}</span>}
      {date && <span className="vm-date">{date}</span>}
      {demo && <span className="vm-demo">Démo</span>}
    </div>
  );
}
