-- Coordonnées : chacun décide de montrer son téléphone dans le répertoire (non par défaut)
alter table profils add column if not exists telephone_visible boolean not null default false;
drop function if exists repertoire(text, text, text, int, text, text, int, int);
create function repertoire(p_recherche text default null, p_ville text default null, p_departement text default null,
                           p_village_id int default null, p_competence text default null, p_langue text default null,
                           p_limite int default 50, p_decalage int default 0)
returns table(id uuid, prenom text, nom text, ville text, departement text, village text, metier text,
              competences text[], langues text[], precisions text, cote_mere text, village2 text, telephone text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q text;
begin
  perform _exiger_membre_adulte();
  if not (porte_la_carte() or est_gouvernement()) then raise exception 'Le répertoire est réservé aux porteurs de la carte.'; end if;
  q := '%' || replace(replace(replace(btrim(coalesce(p_recherche, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select p.id, p.prenom, p.nom, p.ville, p.departement, coalesce(v.nom, p.village), p.metier,
           p.competences_codes, p.langues_codes, p.competences,
           case when p.afficher_cote_mere then (select cote_mere(x.id) from personnes x where x.profil_id = p.id) end,
           v2.nom,
           case when p.telephone_visible then nullif(btrim(p.telephone), '') end
      from profils p left join villages v on v.id = p.village_id left join villages v2 on v2.id = p.village2_id
     where p.visible_annuaire
       and p.charte_signee_le is not null
       and p.date_naissance is not null
       and p.date_naissance <= current_date - interval '18 years'
       and p.foyer_parent_id is null
       and p.statut is distinct from 'suspendue'
       and p.id <> auth.uid()
       and (p_recherche is null or (coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'') || ' ' || coalesce(p.metier,'')) ilike q)
       and (p_ville is null or p.ville ilike p_ville)
       and (p_departement is null or p.departement = p_departement)
       and (p_village_id is null or p.village_id = p_village_id or p.village2_id = p_village_id)
       and (p_competence is null or p_competence = any(p.competences_codes))
       and (p_langue is null or p_langue = any(p.langues_codes))
     order by p.nom, p.prenom
     limit least(greatest(coalesce(p_limite, 50), 1), 100) offset greatest(coalesce(p_decalage, 0), 0);
end $$;

revoke all on function repertoire(text, text, text, int, text, text, int, int) from public, anon;
grant execute on function repertoire(text, text, text, int, text, text, int, int) to authenticated;
