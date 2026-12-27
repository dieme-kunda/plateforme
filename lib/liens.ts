// Liens des ressources, offres et contenus (V9 correctifs, 27/12) : ce que l'équipe doit voir avant de publier.
// Le président cliquait sur « le lien » d'une carte et arrivait sur l'accueil de la CAF : le lien enregistré était la page
// d'accueil du site (https://www.caf.fr), pas la page précise. On montre donc toujours l'adresse exacte, et on signale
// un lien « général » (racine d'un site) comme « à vérifier ».

/** Adresse http(s) valide, sinon null. */
export function lienValide(l?: string | null): URL | null {
  const t = (l ?? '').trim();
  if (!/^https?:\/\//i.test(t)) return null;
  try { return new URL(t); } catch { return null; }
}

/** Domaine lisible : « www.caf.fr » → « caf.fr ». */
export function domaineDe(l?: string | null): string {
  const u = lienValide(l);
  return u ? u.hostname.replace(/^www\./, '') : '';
}

/** Vrai pour la page d'accueil d'un site (aucun chemin, aucune recherche) : rarement la bonne page pour une aide précise. */
export function lienGeneral(l?: string | null): boolean {
  const u = lienValide(l);
  return !!u && (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash;
}

export type ALaVerifier = { cle: 'lien_absent' | 'lien_general' | 'lien_http' | 'texte_court' | 'texte_a_rediger' | 'date_passee'; titre: string; detail: string };

/** Ce qu'il faut vérifier sur une ressource ou une offre (contrôles simples, faits dans le navigateur). */
export function aVerifier(x: { lien?: string | null; description?: string | null; date_limite?: string | null }, avecLien = true): ALaVerifier[] {
  const out: ALaVerifier[] = [];
  const l = (x.lien ?? '').trim();
  if (avecLien) {
    if (!l) out.push({ cle: 'lien_absent', titre: 'Lien à ajouter', detail: 'Aucun lien n’est enregistré : la famille ne pourra pas ouvrir la page de l’organisme.' });
    else if (!lienValide(l)) out.push({ cle: 'lien_absent', titre: 'Lien à corriger', detail: `L’adresse « ${l} » n’est pas une adresse web (elle doit commencer par https://).` });
    else {
      if (/^http:\/\//i.test(l)) out.push({ cle: 'lien_http', titre: 'Lien non sécurisé', detail: 'L’adresse commence par http:// : préférez la version https:// si elle existe.' });
      if (lienGeneral(l)) out.push({ cle: 'lien_general', titre: 'Lien à vérifier', detail: `Ce lien mène à l’accueil du site ${domaineDe(l)}, pas à la page précise. Mettez l’adresse de la page exacte.` });
    }
  }
  const t = (x.description ?? '').trim();
  if (/à rédiger|a rediger|non lu|non vérifié/i.test(t)) out.push({ cle: 'texte_a_rediger', titre: 'Texte à revoir', detail: 'Le texte contient encore une mention « à rédiger » ou « non vérifié ».' });
  else if (t.length < 40) out.push({ cle: 'texte_court', titre: 'Texte à revoir', detail: t ? 'Le descriptif est très court : la famille doit comprendre de quoi il s’agit sans ouvrir le lien.' : 'Aucun descriptif : ajoutez quelques phrases (pour qui, comment en profiter).' });
  if (x.date_limite && x.date_limite < new Date().toISOString().slice(0, 10)) out.push({ cle: 'date_passee', titre: 'Date passée', detail: 'La date limite est dépassée : à écarter, sauf si l’offre est renouvelée.' });
  return out;
}

export type ResultatLien = { etat: 'ok' | 'redirige' | 'erreur' | 'injoignable' | 'refuse'; code?: number; adresse?: string; message: string };
