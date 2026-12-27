// Pictogrammes du site public (V9) : trait 1,75 px sur une grille de 24, bouts arrondis.
// Tracés repris du jeu d'icônes des maquettes V9 (V9-design/site.html). Toujours décoratifs : le texte voisin porte le sens.
const TRACES: Record<string, string> = {
  horloge: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendrier: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  coche: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  cadenas: '<rect x="5.5" y="10.5" width="13" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  balance: '<path d="M12 4v16M7.5 20h9M5 7.5h14"/><path d="M5 7.5 2.8 13a2.3 2.3 0 0 0 4.4 0zM19 7.5 16.8 13a2.3 2.3 0 0 0 4.4 0z"/>',
  tel: '<path d="M7.5 3.5 10 8l-2 1.8a11 11 0 0 0 6.2 6.2L16 14l4.5 2.5-.8 3a2 2 0 0 1-2.1 1.4C10.4 20.3 3.7 13.6 3.1 6.4A2 2 0 0 1 4.5 4.3z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  croix: '<path d="M6 6l12 12M18 6 6 18"/>',
  bulle: '<path d="M20.5 11.5c0 4.1-3.8 7.5-8.5 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6c-1.1-1.4-1.8-3.1-1.8-4.9C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.5z"/>',
  lieu: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>',
  'lien-ext': '<path d="M14 4.5h5.5V10M19.5 4.5l-8 8"/><path d="M17.5 13.5v5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h5"/>',
  doc: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9 12.5h6M9 16h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  moins: '<path d="M5 12h14"/>',
  hautparleur: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  telecharger: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
};

export default function Icone({ n, taille }: { n: keyof typeof TRACES | string; taille?: number }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      style={taille ? { width: taille, height: taille } : undefined}
      dangerouslySetInnerHTML={{ __html: TRACES[n] ?? '' }} />
  );
}
