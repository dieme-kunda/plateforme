-- Retrouver un proche déjà inscrit par son nom (pour le relier à sa famille sans connaître son numéro)
-- Ne renvoie que de quoi le reconnaître : prénom, nom, ville, village, année de naissance. Le lien n'est créé
-- qu'après acceptation par la personne elle-même (demander_rattachement / repondre_rattachement).
create or replace function chercher_proche(q text)
returns table(id uuid, prenom text, nom text, nom_usage text, ville text, village text, annee_naissance int)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare t text := btrim(coalesce(q, ''));
begin
  perform _exiger_membre_adulte();
  if char_length(t) < 3 then return; end if;
  return query
    select p.id, p.prenom, p.nom, p.nom_usage, p.ville, coalesce(v.nom, p.village), extract(year from p.date_naissance)::int
      from profils p left join villages v on v.id = p.village_id
     where p.id <> auth.uid() and p.charte_signee_le is not null and p.date_naissance is not null
       and not est_mineur(p.id) and p.foyer_parent_id is null and p.statut is distinct from 'suspendue'
       and (extensions.unaccent(lower(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'')))
              like '%' || extensions.unaccent(lower(t)) || '%'
            or extensions.unaccent(lower(coalesce(p.nom,'') || ' ' || coalesce(p.prenom,''))) like '%' || extensions.unaccent(lower(t)) || '%'
            or extensions.unaccent(lower(coalesce(p.prenom,'') || ' ' || coalesce(p.nom_usage,''))) like '%' || extensions.unaccent(lower(t)) || '%')
     order by p.nom, p.prenom
     limit 8;
end $$;
revoke all on function chercher_proche(text) from public, anon;
grant execute on function chercher_proche(text) to authenticated;
