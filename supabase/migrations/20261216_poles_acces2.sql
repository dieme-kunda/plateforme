-- Tout membre d'un pôle peut scanner à l'accueil des événements
create or replace function peut_pointer() returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement()
      or exists(select 1 from profils where id = auth.uid() and benevole)
      or exists(select 1 from pole_membres where profil_id = auth.uid());
$$;

-- Traiter une demande : la jeune relève suit, mais ne modifie pas
create or replace function traite_demande(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (x.sante and (x.referent_id = auth.uid() or dirige_le_pole(x.pole_id)))
   or (not x.sante and (est_gouvernement() or exists(select 1 from pole_membres m where m.profil_id = auth.uid()
                          and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')))));
$$;

-- Contact de l'auteur d'une demande, pour ceux qui la traitent (la famille a demandé de l'aide à ce pôle)
create or replace function contact_demande(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not traite_demande(p_demande) then raise exception 'Réservé à ceux qui traitent cette demande.'; end if;
  select jsonb_build_object('nom', trim(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'')), 'telephone', nullif(btrim(p.telephone), ''),
                            'email', p.email, 'ville', p.ville)
    into r from demandes d join profils p on p.id = d.auteur_id where d.id = p_demande;
  return r;
end $$;
revoke all on function contact_demande(uuid) from public, anon;
grant execute on function contact_demande(uuid) to authenticated;
