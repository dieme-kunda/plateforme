-- Accompagnateurs (décision du président, 18/12/2026) : on raisonne en NET, pour motiver.
--  Demi-journée : 30 € net. Journée : 60 € net. La facture de l'auto-entrepreneur = net ÷ (1 − 25,8 %)
--  (cotisations BNC 25,6 % + formation 0,2 %). Les frais de voiture sont remboursés au kilomètre
--  (barème fiscal, 5 CV jusqu'à 5 000 km : 0,636 €/km), pour les bénévoles comme pour les rémunérés.

delete from reglages where cle in ('indemnite_accomp_jour', 'indemnite_accomp_demi');
insert into reglages (cle, valeur, libelle) values
  ('accomp_net_jour', '60', 'Accompagnateurs : ce que l''accompagnateur garde en net pour une journée (€)'),
  ('accomp_net_demi', '30', 'Accompagnateurs : ce que l''accompagnateur garde en net pour une demi-journée de moins de 4 h (€)'),
  ('accomp_taux_charges', '25.8', 'Accompagnateurs : cotisations d''auto-entrepreneur à ajouter au net (%)'),
  ('accomp_frais_km', '0.636', 'Accompagnateurs : frais de voiture remboursés par kilomètre (€)')
on conflict (cle) do update set valeur = excluded.valeur, libelle = excluded.libelle;

alter table accompagnements add column if not exists km int check (km between 0 and 2000);

create or replace function _net_sortie(e evenements) returns numeric
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(_montant_reglage(case when e.fin is not null and e.fin - e.debut < interval '4 hours' then 'accomp_net_demi' else 'accomp_net_jour' end), 0);
$$;

-- Montant facturé (ce que la maison paie) : le net, plus les cotisations de l'auto-entrepreneur
create or replace function _indemnite_sortie(e evenements) returns numeric
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select round(_net_sortie(e) / (1 - coalesce(_montant_reglage('accomp_taux_charges'), 25.8) / 100), 2);
$$;
revoke all on function _net_sortie(evenements), _indemnite_sortie(evenements) from public, anon, authenticated;

drop function if exists sorties_a_accompagner();
create function sorties_a_accompagner()
returns table(id uuid, titre text, debut timestamptz, fin timestamptz, lieu text, pole text, participants int, mineurs int,
              requis int, retenus int, volontaires int, mon_statut text, indemnite numeric, net numeric, frais_km numeric)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare moi accompagnateurs;
begin
  select * into moi from accompagnateurs where profil_id = auth.uid() and actif;
  if moi.profil_id is null then return; end if;
  return query
    select e.id, e.titre, e.debut, e.fin, coalesce(e.lieu, e.adresse), po.nom, f.total, f.moins6 + f.mineurs6,
           accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6),
           (select count(*)::int from accompagnements a where a.evenement_id = e.id and a.statut = 'retenu'),
           (select count(*)::int from accompagnements a where a.evenement_id = e.id and a.statut = 'volontaire'),
           (select a.statut from accompagnements a where a.evenement_id = e.id and a.profil_id = auth.uid()),
           case when moi.paiement = 'facture' then _indemnite_sortie(e) else 0 end,
           case when moi.paiement = 'facture' then _net_sortie(e) else 0 end,
           coalesce(_montant_reglage('accomp_frais_km'), 0)
      from evenements e left join poles po on po.id = e.pole_id, lateral _effectifs_sortie(e.id) f
     where e.type = 'sortie' and e.statut = 'publie' and e.debut > now()
       and (exists(select 1 from accompagnements a where a.evenement_id = e.id and a.profil_id = auth.uid())
            or (select count(*) from accompagnements a where a.evenement_id = e.id and a.statut = 'retenu')
               < accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6))
     order by e.debut;
end $$;

create or replace function accompagnement_sortie(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare e evenements; f record; requis int; ind numeric; net numeric; tkm numeric; lst jsonb; cout numeric; frais numeric;
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select * into e from evenements where id = p_ev;
  select * into f from _effectifs_sortie(p_ev);
  requis := accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6);
  ind := _indemnite_sortie(e); net := _net_sortie(e); tkm := coalesce(_montant_reglage('accomp_frais_km'), 0);
  select coalesce(jsonb_agg(jsonb_build_object(
           'profil_id', p.id, 'nom', nom_affiche(p.id), 'numero', p.numero_membre, 'telephone', p.telephone,
           'age', _age(p.date_naissance, null), 'statut', a.statut, 'avec_vehicule', a.avec_vehicule, 'message', a.message, 'km', a.km,
           'permis', c.permis, 'vehicule', c.vehicule, 'places', c.places, 'bafa', c.bafa, 'secourisme', c.secourisme,
           'publics', c.publics, 'paiement', c.paiement, 'remarque', c.remarque)
         order by case a.statut when 'retenu' then 0 when 'volontaire' then 1 when 'pas_retenu' then 2 else 3 end, a.created_at), '[]')
    into lst
    from accompagnements a join profils p on p.id = a.profil_id left join accompagnateurs c on c.profil_id = a.profil_id
   where a.evenement_id = p_ev;
  select coalesce(sum(case when c.paiement = 'facture' then ind else 0 end), 0),
         coalesce(sum(case when a.avec_vehicule then round(coalesce(a.km, 0) * tkm, 2) else 0 end), 0)
    into cout, frais
    from accompagnements a left join accompagnateurs c on c.profil_id = a.profil_id
   where a.evenement_id = p_ev and a.statut = 'retenu';
  return jsonb_build_object('participants', f.total, 'moins6', f.moins6, 'mineurs6', f.mineurs6, 'capacite', e.capacite,
    'requis', requis, 'requis_si_complet', case when e.capacite is not null then accompagnateurs_requis(e.capacite, 0, 0) end,
    'indemnite', ind, 'net', net, 'frais_km', tkm, 'demi_journee', e.fin is not null and e.fin - e.debut < interval '4 hours',
    'cout_prevu', cout + frais, 'cout_indemnites', cout, 'cout_frais', frais, 'liste', lst,
    'disponibles', (select count(*) from accompagnateurs c where c.actif));
end $$;

-- Kilomètres aller-retour d'un accompagnateur qui vient en voiture (saisis par l'équipe)
create or replace function fixer_km_accompagnateur(p_ev uuid, p_profil uuid, p_km int) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if p_km is not null and (p_km < 0 or p_km > 2000) then raise exception 'Indiquez des kilomètres entre 0 et 2 000.'; end if;
  update accompagnements set km = p_km where evenement_id = p_ev and profil_id = p_profil;
end $$;
grant execute on function sorties_a_accompagner(), fixer_km_accompagnateur(uuid, uuid, int) to authenticated;
