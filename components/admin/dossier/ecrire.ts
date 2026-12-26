'use client';
// « Écrire » depuis le back-office : même mécanisme que le répertoire de l'espace membre (components/famille/Repertoire.tsx) :
// ouvrir_conversation(autre) crée ou retrouve la conversation privée, puis on ouvre Messages de l'espace sur ce salon
// (/espace#messages/<salon>). La conversation est privée : elle n'apparaît jamais dans le dossier.
import type { createClient } from '@/lib/supabase/client';

type Sb = ReturnType<typeof createClient>;

export async function ouvrirConversation(sb: Sb, profilId: string): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const { data, error } = await sb.rpc('ouvrir_conversation', { autre: profilId });
  if (error || !data) {
    const m = String(error?.message ?? '');
    if (/porteurs de la carte/i.test(m)) return { ok: false, erreur: 'La messagerie est réservée aux porteurs de la carte : votre carte doit être active pour écrire.' };
    if (/Charte/i.test(m)) return { ok: false, erreur: 'Signez d’abord la charte dans votre espace pour utiliser la messagerie.' };
    if (/impossible/i.test(m)) return { ok: false, erreur: 'La messagerie ne relie pas un adulte et un mineur. Écrivez plutôt à son parent.' };
    return { ok: false, erreur: m || 'La conversation n’a pas pu s’ouvrir. Réessayez dans un instant.' };
  }
  window.location.href = `/espace#messages/${encodeURIComponent(String(data))}`;
  return { ok: true };
}
