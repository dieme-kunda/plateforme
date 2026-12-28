// POINT D'ACCROCHE (développeur C) : la page publique « La maison en chiffres » (maquette 10). C remplace entièrement ce
// fichier. Tant que c'est l'accroche, la page n'existe pas (404) : rien de public avant la vraie page.
import { notFound } from 'next/navigation';

export default function Chiffres() {
  notFound();
}
