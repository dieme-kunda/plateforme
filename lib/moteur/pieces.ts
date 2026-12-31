// Pièces du moteur : règle de la maison (coordinateur, 31/12) que la base impose. Fonctions pures, testées.
//  - Le chemin de stockage est TOUJOURS opaque : demandes/<demande>/<uuid>.<ext>. Jamais dérivé du nom d'origine, qui peut
//    contenir une nationalité ou « titre de séjour ».
//  - Le nom envoyé et affiché ne reprend jamais le nom du fichier du téléphone : c'est le nom de la ligne du dossier (« à quoi sert
//    ce papier »), ou « Papier » ; une pièce d'identité s'appelle toujours « Pièce d'identité ».
export const NOM_IDENTITE = 'Pièce d’identité';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Extension courte et sûre, d'après le nom ou le type du fichier. */
export function extension(nom: string | null | undefined, type: string | null | undefined): string {
  const e = (String(nom ?? '').match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? String(type ?? '').split('/')[1] ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
  return e === 'jpeg' ? 'jpg' : e === 'mpeg' ? 'mp3' : e || 'bin';
}
/** Chemin opaque de stockage. */
export function cheminPiece(demande: string, id: string, ext: string): string {
  if (!UUID.test(demande) || !UUID.test(id)) throw new Error('identifiant invalide');
  return `demandes/${demande}/${id}.${ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin'}`;
}
/** Une ligne d'identité (nature, ou identifiant de ligne) : son papier s'appelle toujours « Pièce d'identité ». */
export const estIdentite = (ligne?: string | null, nature?: string | null) => nature === 'identite' || /(^|_)identite($|_)/.test(String(ligne ?? ''));
/** Nom envoyé et affiché : celui de la ligne (sans barre oblique, 80 caractères au plus), ou un nom donné, ou « Papier ». */
export function nomPiece({ ligne, nomLigne, nature, ext, defaut }: { ligne?: string | null; nomLigne?: string | null; nature?: string | null; ext: string; defaut?: string }): string {
  const base = estIdentite(ligne, nature) ? NOM_IDENTITE : (nomLigne || defaut || 'Papier').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${base}.${ext}`;
}
/** Nom à afficher pour une pièce déjà en base (une pièce d'identité garde toujours ce nom, quoi qu'ait écrit l'envoi). */
export function nomAffiche(p: { nom_fichier?: string | null; libelle?: string | null; ligne_id?: string | null }, natureLigne?: string | null): string {
  if (estIdentite(p.ligne_id, natureLigne) || /^pi[eè]ce d.identit/i.test(String(p.libelle ?? ''))) return NOM_IDENTITE;
  return p.libelle || p.nom_fichier || 'Papier';
}
