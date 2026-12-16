-- Déjà appliquée en production le 16/12/2026 (droits des fonctions, fiche famille, compteur du forum)
revoke execute on function creer_profil(), proteger_profil(), journaliser(), message_auteur(), router_demande() from public, anon, authenticated;
revoke execute on function encaisser(uuid,objet_paiement,numeric,moyen_paiement,text) from public, anon;
revoke execute on function marquer_depose(uuid[],date) from public, anon;
revoke execute on function suivi_demandes() from public, anon;
revoke execute on function stats_gouvernement() from public, anon;
revoke execute on function pointer(uuid,text) from public, anon;
revoke execute on function carte_equipe(uuid) from public, anon;
revoke execute on function ouvrir_conversation(uuid) from public, anon;
revoke execute on function signer_charte(text) from public, anon;
revoke execute on function annuaire() from public, anon;
grant execute on function encaisser(uuid,objet_paiement,numeric,moyen_paiement,text), marquer_depose(uuid[],date),
  suivi_demandes(), stats_gouvernement(), pointer(uuid,text), carte_equipe(uuid), ouvrir_conversation(uuid),
  signer_charte(text), annuaire() to authenticated;
grant execute on function inscrire_evenement(text,text,text,text,int), verifier_carte(uuid), mon_prix(text) to anon, authenticated;

alter table profils add column if not exists conjoint text;
alter table profils add column if not exists enfants text;
alter table profils add column if not exists fratrie text;
alter table profils add column if not exists apport text;
create or replace function compteur_forum() returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(i.nb_personnes),0)::int from inscriptions i join evenements e on e.id = i.evenement_id where e.slug = 'forum-2027';
$$;
grant execute on function compteur_forum() to anon, authenticated;
create or replace function mon_billet(ev_slug text) returns text
language sql stable security definer set search_path = public as $$
  select i.code from inscriptions i join evenements e on e.id = i.evenement_id where e.slug = ev_slug and i.profil_id = auth.uid();
$$;
revoke execute on function mon_billet(text) from public, anon;
grant execute on function mon_billet(text) to authenticated;
