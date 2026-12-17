-- Scanner en deux modes.
-- 1) « Vérifier une carte » : fiche_scan() montre l'état de la carte, la cotisation, les activités suivies
--    et, pour le gouvernement et la trésorerie seulement, les derniers paiements.
-- 2) « Accueil d'une activité » : scanner_evenement() ne fait plus entrer en silence un membre non inscrit :
--    il répond « pas inscrit » et l'équipe choisit de l'ajouter à la liste (p_ajouter).
--    La réponse dit aussi si l'inscription est payée et ce qui reste à régler.

create or replace function public._jeton_de(v text) returns uuid
language sql immutable set search_path = public as $$
  select case when v ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
              then lower(substring(v from '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})'))::uuid end;
$$;

create or replace function public.fiche_scan(p_valeur text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p profils; j uuid; voir_argent boolean; res jsonb;
begin
  if not peut_pointer() then raise exception 'Réservé à l''équipe d''accueil'; end if;
  j := _jeton_de(coalesce(p_valeur, ''));
  if j is null then return jsonb_build_object('trouve', false, 'message', 'Ce QR n''est pas une carte de membre. Pour un billet, choisissez d''abord l''activité.'); end if;
  select * into p from profils where carte_jeton = j;
  if p.id is null then return jsonb_build_object('trouve', false, 'message', 'Carte inconnue.'); end if;
  voir_argent := est_gouvernement() or est_tresorerie();
  res := jsonb_build_object(
    'trouve', true,
    'id', p.id,
    'nom', nom_affiche(p.id),
    'numero', p.numero_membre,
    'ville', p.ville,
    'mineur', est_mineur(p.id),
    'statut', p.statut,
    'carte_valide', carte_valide(p.id),
    'carte_jusquau', p.carte_valide_jusquau,
    'formule', case when paie_prix_cotisant(p.id) then p.formule::text else 'carte_seule' end,
    'cotisation_jusquau', p.cotisation_a_jour_jusquau,
    'cotisation_a_jour', coalesce(p.cotisation_a_jour_jusquau >= current_date, false),
    'charte', p.charte_signee_le is not null,
    'voir_argent', voir_argent,
    'activites', coalesce((
      select jsonb_agg(x order by x->>'date' desc) from (
        select jsonb_build_object('titre', e.titre, 'date', e.debut, 'present', i.pointe_le is not null,
                                  'paye', i.paye_le is not null, 'prix', i.prix_applique, 'annulee', i.annulee_le is not null) x
          from inscriptions i join evenements e on e.id = i.evenement_id
         where i.profil_id = p.id order by e.debut desc limit 12) t), '[]'::jsonb),
    'paiements', case when voir_argent then coalesce((
      select jsonb_agg(x order by x->>'le' desc) from (
        select jsonb_build_object('le', pa.created_at, 'objet', pa.objet, 'montant', pa.montant, 'moyen', pa.moyen,
                                  'recu', pa.numero_recu, 'sens', pa.sens) x
          from paiements pa where pa.profil_id = p.id order by pa.created_at desc limit 12) t), '[]'::jsonb) else null end
  );
  return res;
end $$;

create or replace function public.scanner_evenement(p_ev uuid, p_valeur text, p_ajouter boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(p_valeur, '')); j uuid; p profils; r inscriptions; e evenements;
        pt record; acc inscription_personnes; v_code text; prix numeric;
begin
  if not peut_pointer() then raise exception 'Réservé à l''équipe d''accueil'; end if;
  select * into e from evenements where id = p_ev;
  if e.id is null then raise exception 'Activité introuvable.'; end if;
  j := _jeton_de(v);
  if j is not null and v ~* '/verif/' then
    select * into p from profils where carte_jeton = j;
    if p.id is null then return jsonb_build_object('statut', 'inconnu', 'message', 'Carte inconnue.'); end if;
    select * into r from inscriptions where evenement_id = p_ev and profil_id = p.id;
    if r.id is null or r.annulee_le is not null then
      if not p_ajouter then
        prix := case when paie_prix_cotisant(p.id) then coalesce(e.prix_cotisant, e.prix_carte, 0) else coalesce(e.prix_carte, 0) end;
        return jsonb_build_object('statut', 'non_inscrit', 'nom', nom_affiche(p.id), 'numero', p.numero_membre,
          'carte_valide', carte_valide(p.id), 'prix', prix, 'annulee', r.id is not null,
          'message', case when r.id is not null then 'Son inscription avait été annulée.' else 'Cette personne n''est pas sur la liste.' end);
      end if;
      prix := case when paie_prix_cotisant(p.id) then coalesce(e.prix_cotisant, e.prix_carte, 0) else coalesce(e.prix_carte, 0) end;
      if r.id is null then
        insert into inscriptions(evenement_id, profil_id, nom, telephone, email, prix_applique)
        values (p_ev, p.id, nom_affiche(p.id), p.telephone, p.email, prix) returning * into r;
      else
        update inscriptions set annulee_le = null where id = r.id returning * into r;
      end if;
    end if;
  end if;

  select * into pt from pointer(p_ev, v) limit 1;
  if not coalesce(pt.ok, false) then
    return jsonb_build_object('statut', case when pt.message ilike '%annul%' then 'annule' else 'inconnu' end, 'nom', pt.nom, 'message', pt.message);
  end if;

  -- L'inscription concernée, pour dire si c'est payé
  if r.id is null then
    v_code := upper(regexp_replace(v, '^.*[/=]', ''));
    select * into r from inscriptions where evenement_id = p_ev and inscriptions.code = v_code;
    if r.id is null then
      select a.* into acc from inscription_personnes a join inscriptions i on i.id = a.inscription_id where i.evenement_id = p_ev and a.code = v_code;
      if acc.id is not null then select * into r from inscriptions where id = acc.inscription_id; end if;
    end if;
  else
    select * into r from inscriptions where id = r.id;
  end if;

  return jsonb_build_object(
    'statut', case when pt.deja then 'deja' else 'entre' end,
    'nom', pt.nom, 'message', pt.message,
    'ajoute', p_ajouter,
    'inscription_id', r.id, 'inscrit_nom', r.nom, 'nb_personnes', r.nb_personnes,
    'prix', coalesce(r.prix_applique, 0), 'paye', r.paye_le is not null,
    'a_regler', coalesce(r.prix_applique, 0) > 0 and r.paye_le is null,
    'carte_valide', case when p.id is not null then carte_valide(p.id) end);
end $$;

drop function if exists public.liste_accueil(uuid);
create function public.liste_accueil(p_evenement uuid)
returns table(id uuid, code text, nom text, nb_personnes integer, profil_id uuid, pointe_le timestamptz, prix numeric, paye boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (peut_pointer() or peut_gerer_evenement(p_evenement)) then raise exception 'Réservé à l''équipe d''accueil'; end if;
  return query select i.id, i.code, i.nom, i.nb_personnes, i.profil_id, i.pointe_le, i.prix_applique, i.paye_le is not null
    from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null order by i.nom;
end $$;

revoke all on function public.fiche_scan(text) from public, anon;
revoke all on function public.scanner_evenement(uuid, text, boolean) from public, anon;
revoke all on function public.liste_accueil(uuid) from public, anon;
grant execute on function public.fiche_scan(text) to authenticated;
grant execute on function public.scanner_evenement(uuid, text, boolean) to authenticated;
grant execute on function public.liste_accueil(uuid) to authenticated;
