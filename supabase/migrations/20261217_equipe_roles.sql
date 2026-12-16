-- Équipe et rôles : postes du bureau, nomination dans les pôles, accès, avec messages clairs (plus d'échec silencieux).

-- Poste statutaire du bureau (affiché dans l'organigramme)
alter table profils add column if not exists fonction_bureau text
  check (fonction_bureau in ('president','vice_president','secretaire','secretaire_adjoint','tresorier','tresorier_adjoint'));


-- Seul un administrateur change le poste du bureau (protection ajoutée au garde-fou existant)
create or replace function proteger_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('dk.systeme', true) = '1' then new.updated_at := now(); return new; end if;
  if auth.uid() is not null and not est_gouvernement() then
    new.role := old.role; new.statut := old.statut; new.formule := old.formule;
    new.carte_valide_jusquau := old.carte_valide_jusquau; new.cotisation_a_jour_jusquau := old.cotisation_a_jour_jusquau;
    new.intervenant := old.intervenant; new.benevole := old.benevole;
    new.numero_membre := old.numero_membre; new.carte_jeton := old.carte_jeton;
    new.charte_signee_le := old.charte_signee_le; new.charte_signature := old.charte_signature;
    new.foyer_parent_id := old.foyer_parent_id; new.saisie_aidee_par := old.saisie_aidee_par;
  end if;
  if auth.uid() is not null and not est_admin() then
    new.role := old.role; new.fonction_bureau := old.fonction_bureau;
  end if;
  if new.lien = 'ami' and coalesce(trim(new.parrain),'') = '' and new.fiche_complete then
    raise exception 'Un ami de la maison doit indiquer qui le présente.';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Vue d'ensemble de l'équipe (gouvernement et responsables de pôle)
create or replace function equipe() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare dirige_un boolean;
begin
  select exists(select 1 from pole_membres where profil_id = auth.uid() and fonction in ('responsable','adjoint')) into dirige_un;
  if not (est_gouvernement() or dirige_un) then raise exception 'Réservé au gouvernement et aux responsables de pôle.'; end if;
  return jsonb_build_object(
    'bureau', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'prenom', p.prenom, 'nom', p.nom, 'role', p.role, 'fonction_bureau', p.fonction_bureau)
        order by array_position(array['president','vice_president','secretaire','secretaire_adjoint','tresorier','tresorier_adjoint'], p.fonction_bureau), p.nom)
      from profils p where p.role in ('gouvernement','admin') or p.fonction_bureau is not null), '[]'),
    'poles', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'nom', o.nom, 'couleur', o.couleur, 'actif', o.actif,
        'membres', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'prenom', p.prenom, 'nom', p.nom, 'fonction', m.fonction)
            order by array_position(array['responsable','adjoint','charge_mission','jeune_releve']::fonction_pole[], m.fonction), p.nom)
          from pole_membres m join profils p on p.id = m.profil_id where m.pole_id = o.id), '[]')) order by o.ordre)
      from poles o), '[]'),
    'benevoles', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom) order by nom) from profils where benevole), '[]'),
    'intervenants', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom) order by nom) from profils where intervenant), '[]')
  );
end $$;
grant execute on function equipe() to authenticated;

-- Nommer quelqu'un dans un pôle : le gouvernement pour tout ; le responsable ou l'adjoint pour ses chargés de mission et jeunes
create or replace function nommer_au_pole(p_profil uuid, p_pole text, p_fonction fonction_pole) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (est_gouvernement() or (dirige_le_pole(p_pole) and p_fonction in ('charge_mission','jeune_releve'))) then
    raise exception 'Vous ne pouvez pas nommer à ce poste. Le gouvernement nomme les responsables et les adjoints.';
  end if;
  if not exists(select 1 from profils where id = p_profil) then raise exception 'Membre introuvable.'; end if;
  if not exists(select 1 from poles where id = p_pole) then raise exception 'Pôle introuvable.'; end if;
  insert into pole_membres (pole_id, profil_id, fonction) values (p_pole, p_profil, p_fonction)
  on conflict (pole_id, profil_id) do update set fonction = excluded.fonction;
  select count(*) into n from pole_membres where profil_id = p_profil;
  return jsonb_build_object('ok', true, 'nb_postes', n);
end $$;
grant execute on function nommer_au_pole(uuid, text, fonction_pole) to authenticated;

create or replace function retirer_du_pole(p_profil uuid, p_pole text) returns void
language plpgsql security definer set search_path = public as $$
declare f fonction_pole;
begin
  select fonction into f from pole_membres where profil_id = p_profil and pole_id = p_pole;
  if f is null then return; end if;
  if not (est_gouvernement() or (dirige_le_pole(p_pole) and f in ('charge_mission','jeune_releve'))) then
    raise exception 'Seul le gouvernement retire un responsable ou un adjoint.';
  end if;
  delete from pole_membres where profil_id = p_profil and pole_id = p_pole;
end $$;
grant execute on function retirer_du_pole(uuid, text) to authenticated;

-- Accès et poste du bureau : messages clairs au lieu d'un refus silencieux
create or replace function definir_acces(p_profil uuid, p_role role_plateforme default null, p_fonction_bureau text default null,
  p_benevole boolean default null, p_intervenant boolean default null, p_retirer_fonction boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  if (p_role is not null or p_fonction_bureau is not null or p_retirer_fonction) and not est_admin() then
    raise exception 'Seul un administrateur change l’accès au back-office ou un poste du bureau.';
  end if;
  if p_profil = auth.uid() and p_role is not null and p_role <> 'admin' then
    raise exception 'Vous ne pouvez pas retirer votre propre accès administrateur.';
  end if;
  if p_fonction_bureau is not null then
    -- un poste du bureau n'a qu'un titulaire
    perform set_config('dk.systeme', '1', true);
    update profils set fonction_bureau = null where fonction_bureau = p_fonction_bureau and id <> p_profil;
    perform set_config('dk.systeme', '', true);
  end if;
  update profils set
    role = coalesce(p_role, role),
    fonction_bureau = case when p_retirer_fonction then null else coalesce(p_fonction_bureau, fonction_bureau) end,
    benevole = coalesce(p_benevole, benevole),
    intervenant = coalesce(p_intervenant, intervenant)
  where id = p_profil;
  if not found then raise exception 'Membre introuvable.'; end if;
end $$;
grant execute on function definir_acces(uuid, role_plateforme, text, boolean, boolean, boolean) to authenticated;

-- Suspension / levée de carte avec motif inscrit au journal
create or replace function changer_statut_carte(p_profil uuid, p_statut statut_carte, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
declare v_nom text;  -- « nom » serait ambigu avec la colonne profils.nom (erreur 42702)
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  if length(trim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif en quelques mots (10 caractères au moins).'; end if;
  update profils set statut = p_statut where id = p_profil;
  if not found then raise exception 'Membre introuvable.'; end if;
  select trim(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'')) into v_nom from profils p where p.id = auth.uid();
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), v_nom, case when p_statut = 'suspendue' then 'suspension de carte' else 'levée de suspension' end,
          'profils', p_profil::text, jsonb_build_object('motif', trim(p_motif), 'statut', p_statut));
end $$;
grant execute on function changer_statut_carte(uuid, statut_carte, text) to authenticated;

-- Demandes de santé : le bureau désigne le référent sans lire le contenu
create or replace function attribuer_referent(p_demande uuid, p_referent uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  update demandes set referent_id = p_referent,
         statut = case when statut = 'nouvelle' then 'prise_en_charge' else statut end
   where id = p_demande;
  if not found then raise exception 'Demande introuvable.'; end if;
end $$;
revoke all on function attribuer_referent(uuid, uuid) from public, anon;
grant execute on function attribuer_referent(uuid, uuid) to authenticated;
