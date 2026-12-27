// Pied du site public (V9) : fond Nuit, la maison en une phrase, deux colonnes de liens.
// Adresse : seulement la ville du siège (Deuil-la-Barre), jamais la rue de domiciliation.
import Link from 'next/link';
import { URGENCE, URGENCE_TEL } from './poles';

export default function PiedSite() {
  return (
    <footer className="pied-site"><div className="w">
      <div className="pied-site-marque">
        <Link className="marque-site" href="/" aria-label="Diémé Kunda, accueil du site"><img src="/img/monogramme-96.webp" alt="" width={44} height={44} loading="lazy" /><b>Diémé Kunda</b></Link>
        <p>L’organisation familiale des Diémé et de leurs amis, en France et en Casamance. Siège à Deuil-la-Barre (Val-d’Oise).</p>
        <p>Décès ou hospitalisation, jour et nuit : <a href={`tel:${URGENCE_TEL}`}>{URGENCE}</a></p>
        <p>Écrire à la maison : <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a></p>
      </div>
      <div>
        <h2>La maison</h2>
        <ul>
          <li><a href="/#maison">La maison en 1 minute</a></li>
          <li><a href="/#poles">Les pôles</a></li>
          <li><Link href="/actualites">Actualités</Link></li>
          <li><Link href="/emploi">Emploi et stages</Link></li>
          <li><a href="/#sorties">L’agenda</a></li>
          <li><a href="/#adherer">Adhérer</a></li>
        </ul>
      </div>
      <div>
        <h2>Pratique</h2>
        <ul>
          <li><Link href="/espace">Mon espace</Link></li>
          <li><a href="/#questions">Vos questions</a></li>
          <li><a href="/#donner">Faire vivre la maison</a></li>
          <li><Link href="/mentions-legales">Mentions légales et données</Link></li>
        </ul>
        <p className="pied-site-donnees">Vos données ne sont ni vendues ni transmises. Vous pouvez les consulter et les corriger depuis votre espace, et les faire supprimer sur simple demande par e-mail.</p>
      </div>
    </div></footer>
  );
}
