-- =====================================================================
--  Finances : correctifs après vérification comptable (à appliquer APRÈS 20261216_finances.sql).
--  Idempotent (create or replace / drop if exists).
--  1. Un chèque ÉMIS (dépense, remboursement) sort de la Banque (512), pas de « Chèques à encaisser » (511).
--  2. Caisse : les sorties d'espèces (remboursements, dépenses payées en espèces) se déduisent du prochain dépôt.
--     Sinon le dépôt affiche un faux écart, passé en charge (658) : la dépense est comptée deux fois.
--  3. Résultat du tableau = résultat du compte de résultat (écarts de dépôt inclus).
--  4. Dates des activités et demandes du rapport d'AG au fuseau de Paris.
--  5. Tableau du bureau : « encaissé ce mois » net des remboursements, au mois de Paris.
--  6. encaisser() garde la référence (n° de chèque, de transaction) dans sa colonne.
--  7. Policy r_paiements_pole rejouable.
-- =====================================================================

-- ---------- 7. Lecture des reçus d'un pôle par son responsable / adjoint ----------
drop policy if exists r_paiements_pole on paiements;
create policy r_paiements_pole on paiements for select using (pole_id is not null and dirige_le_pole(pole_id));

-- ---------- 2. Dépenses en espèces : rattachées au dépôt qui les déduit ----------
alter table depenses add column if not exists depot_id uuid references depots(id);

-- Écriture d'un paiement : un remboursement en espèces sort de la caisse ; il reste « à déduire » du prochain dépôt
create or replace function _nouveau_paiement(p_profil uuid, p_payeur text, p_objet objet_paiement, p_montant numeric,
    p_moyen moyen_paiement, p_note text, p_reference text, p_evenement uuid, p_inscription uuid, p_pole text,
    p_sens text default 'encaissement', p_origine uuid default null)
returns paiements language plpgsql security definer set search_path = public as $$
declare r paiements; num text;
begin
  if p_montant is null or p_montant <= 0 then raise exception 'Montant invalide'; end if;
  num := case when p_sens = 'remboursement' then 'A-' else 'R-' end || to_char(now(),'YYYY') || '-' || lpad(nextval('numero_recu_seq')::text, 5, '0');
  insert into paiements(numero_recu, profil_id, payeur_nom, objet, montant, moyen, note, encaisse_par, depose_en_banque_le,
                        sens, origine_id, evenement_id, inscription_id, pole_id, reference)
  values (num, p_profil, coalesce(nullif(btrim(p_payeur),''), case when p_profil is not null then nom_affiche(p_profil) end),
          p_objet, round(p_montant, 2), p_moyen, nullif(btrim(coalesce(p_note,'')),''), auth.uid(),
          case when p_moyen = 'especes' or (p_moyen = 'cheque' and p_sens = 'encaissement') then null else current_date end,
          p_sens, p_origine, p_evenement, p_inscription, p_pole, nullif(btrim(coalesce(p_reference,'')),''))
  returning * into r;
  return r;
end $$;

-- ---------- 6. encaisser() avec référence (même droits, même effet sur la carte) ----------
drop function if exists encaisser(uuid,objet_paiement,numeric,moyen_paiement,text);
create or replace function encaisser(p_profil uuid, p_objet objet_paiement, p_montant numeric,
                                     p_moyen moyen_paiement, p_note text default null, p_reference text default null)
returns text language plpgsql security definer set search_path = public as $$
declare r paiements; prof profils;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select * into prof from profils where id = p_profil;
  if p_profil is not null and prof.id is null then raise exception 'Membre introuvable'; end if;
  r := _nouveau_paiement(p_profil, case when p_profil is null then p_note end, p_objet, p_montant, p_moyen, p_note, p_reference, null, null,
                         case when p_objet in ('don','cagnotte') then null else 'finances' end);
  perform set_config('dk.systeme', '1', true);
  if p_objet = 'carte' then
    update profils set statut = 'active', carte_valide_jusquau = (current_date + interval '12 months')::date,
           formule = coalesce(formule_souhaitee, formule, 'carte_seule') where id = p_profil;
  elsif p_objet in ('cotisation_mensuelle','cotisation_senior') then
    update profils set formule = case p_objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
           cotisation_a_jour_jusquau = (greatest(coalesce(cotisation_a_jour_jusquau, current_date), current_date) + interval '1 month')::date
     where id = p_profil;
  end if;
  perform set_config('dk.systeme', '0', true);
  return r.numero_recu;
end $$;
revoke all on function encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text) from public, anon;
grant execute on function encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text) to authenticated;

-- ---------- 2. Dépôt : encaissements − remboursements en espèces − dépenses payées en espèces ----------
-- p_ids : reçus (paiements) et dépenses en espèces, mêlés. Attendu = ce qui doit réellement être dans l'enveloppe.
create or replace function enregistrer_depot(p_ids uuid[], p_date date, p_montant_compte numeric,
                                             p_reference text default null, p_banque text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d uuid; enc numeric; sorties numeric; att numeric; moy text; n int; nb_enc int;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select coalesce(sum(montant), 0), min(moyen::text), count(distinct moyen), count(*) into enc, moy, n, nb_enc
    from paiements where id = any(p_ids) and depose_en_banque_le is null and sens = 'encaissement' and moyen in ('especes','cheque');
  if nb_enc = 0 then raise exception 'Aucun paiement à déposer dans cette sélection.'; end if;
  if n > 1 then raise exception 'Déposez les espèces et les chèques séparément (un bordereau chacun).'; end if;
  sorties := 0;
  if moy = 'especes' then
    sorties := coalesce((select sum(montant) from paiements where id = any(p_ids) and depose_en_banque_le is null
                           and sens = 'remboursement' and moyen = 'especes'), 0)
             + coalesce((select sum(montant) from depenses where id = any(p_ids) and depot_id is null and moyen = 'especes'
                           and valide_le is not null and annule_le is null), 0);
  end if;
  att := enc - sorties;
  if att <= 0 then raise exception 'Les sorties d''espèces dépassent les encaissements sélectionnés : rien à déposer.'; end if;
  if p_date is not null and p_date < (select max((created_at at time zone 'Europe/Paris')::date) from paiements
                                       where id = any(p_ids) and depose_en_banque_le is null) then
    raise exception 'La date du dépôt est antérieure à un reçu sélectionné.';
  end if;
  insert into depots (date_depot, moyen, montant_attendu, montant_compte, reference, banque, note)
  values (coalesce(p_date, current_date), moy, att, coalesce(p_montant_compte, att), p_reference, p_banque, p_note)
  returning id into d;
  update paiements set depose_en_banque_le = coalesce(p_date, current_date), depot_id = d
   where id = any(p_ids) and depose_en_banque_le is null
     and ((sens = 'encaissement' and moyen::text = moy) or (moy = 'especes' and sens = 'remboursement' and moyen = 'especes'));
  if moy = 'especes' then
    update depenses set depot_id = d where id = any(p_ids) and depot_id is null and moyen = 'especes' and valide_le is not null and annule_le is null;
  end if;
  return d;
end $$;

-- Une dépense en espèces déjà déduite d'un dépôt ne s'annule plus (le dépôt la compte)
create or replace function annuler_depense(p_depense uuid, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie'; end if;
  if coalesce(btrim(p_motif),'') = '' then raise exception 'Le motif est obligatoire.'; end if;
  if exists(select 1 from depenses where id = p_depense and depot_id is not null) then
    raise exception 'Cette dépense en espèces est déjà déduite d''un dépôt : elle ne peut plus être annulée.';
  end if;
  update depenses set annule_le = now(), motif_annulation = btrim(p_motif) where id = p_depense and annule_le is null;
end $$;

-- ---------- 1 + 3. Tableau de trésorerie ----------
create or replace function finances_tableau(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare res jsonb;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  with p as (select *, case when sens = 'encaissement' then montant else -montant end as net,
                    (created_at at time zone 'Europe/Paris')::date as jour from paiements),
       pp as (select * from p where jour between p_debut and p_fin),
       d as (select * from depenses where valide_le is not null and annule_le is null and date_depense between p_debut and p_fin),
       ed as (select coalesce(sum(ecart), 0) e from depots where date_depot between p_debut and p_fin)
  select jsonb_build_object(
    'periode', jsonb_build_object('debut', p_debut, 'fin', p_fin),
    'recettes', coalesce((select sum(montant) from pp where sens = 'encaissement'), 0),
    'remboursements', coalesce((select sum(montant) from pp where sens = 'remboursement'), 0),
    'recettes_nettes', coalesce((select sum(net) from pp), 0),
    'depenses', coalesce((select sum(montant) from d), 0),
    -- résultat = produits − charges du journal : recettes nettes − dépenses + écarts de dépôt (658 / 758)
    'resultat', coalesce((select sum(net) from pp), 0) - coalesce((select sum(montant) from d), 0) + (select e from ed),
    'nb_recus', (select count(*) from pp where sens = 'encaissement'),
    'par_objet', coalesce((select jsonb_object_agg(objet, s) from (select objet::text objet, sum(net) s from pp group by 1) z), '{}'),
    'par_moyen', coalesce((select jsonb_object_agg(moyen, s) from (select moyen::text moyen, sum(net) s from pp group by 1) z), '{}'),
    'recettes_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), s) from (select pole_id, sum(net) s from pp group by 1) z), '{}'),
    'depenses_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), s) from (select pole_id, sum(montant) s from d group by 1) z), '{}'),
    'depenses_par_categorie', coalesce((select jsonb_object_agg(categorie, s) from (select categorie, sum(montant) s from d group by 1) z), '{}'),
    'par_mois', coalesce((select jsonb_agg(jsonb_build_object('mois', m, 'recettes', r, 'depenses', dd) order by m) from (
        select to_char(g, 'YYYY-MM') m,
               coalesce((select sum(net) from pp where to_char(jour, 'YYYY-MM') = to_char(g, 'YYYY-MM')), 0) r,
               coalesce((select sum(montant) from d where to_char(date_depense, 'YYYY-MM') = to_char(g, 'YYYY-MM')), 0) dd
          from generate_series(date_trunc('month', p_debut::timestamp), date_trunc('month', p_fin::timestamp), interval '1 month') g) z), '[]'),
    'a_deposer', jsonb_build_object(
        -- espèces réellement en caisse : encaissements non déposés − remboursements et dépenses payés en espèces non encore déduits
        'especes', coalesce((select sum(net) from p where moyen = 'especes' and depose_en_banque_le is null), 0)
                 - coalesce((select sum(montant) from depenses where moyen = 'especes' and depot_id is null and valide_le is not null and annule_le is null), 0),
        'cheques', coalesce((select sum(montant) from p where moyen = 'cheque' and sens = 'encaissement' and depose_en_banque_le is null), 0),
        'plus_ancien', (select min(jour) from p where moyen in ('especes','cheque') and sens = 'encaissement' and depose_en_banque_le is null)),
    'depenses_a_valider', (select count(*) from depenses where valide_le is null and annule_le is null),
    'ecarts', jsonb_build_object(
        'depots', (select e from ed),
        'clotures', coalesce((select sum(ecart) from clotures where jour between p_debut and p_fin), 0)),
    'adhesion', jsonb_build_object(
        'cartes_actives', (select count(*) from profils where carte_valide(id)),
        'cotisants_a_jour', (select count(*) from profils where formule in ('cotisant','senior') and cotisation_a_jour_jusquau >= current_date),
        'cotisations_mensuelles_attendues', coalesce((select sum(case formule when 'senior' then 10 else 30 end) from profils
             where formule in ('cotisant','senior') and carte_valide(id)), 0))
  ) into res;
  return res;
end $$;

-- ---------- 1. Export comptable : chèque émis = Banque ; libellés lisibles ----------
create or replace function export_comptable(p_debut date, p_fin date)
returns table(journal text, date_ecriture date, piece text, compte text, libelle_compte text, libelle text,
              debit numeric, credit numeric, analytique text, tiers text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  return query
  with pc as (select * from plan_comptable),
  pay as (select x.*, (x.created_at at time zone 'Europe/Paris')::date jour,
                 t.compte tc, t.libelle tl, coalesce(t.journal, 'BQ') tj, pr.compte pcpt, pr.libelle pl,
                 case when x.note is not null and x.note <> coalesce(x.payeur_nom, '') then x.note else coalesce(pr.libelle, x.objet::text) end
                   || coalesce(' – ' || x.payeur_nom, '') lib
            from paiements x
            -- chèque reçu : 511 (à encaisser) ; chèque émis pour un remboursement : 512 (banque)
            left join pc t on t.cle = 'tresorerie:' || case when x.sens = 'remboursement' and x.moyen = 'cheque' then 'banque' else x.moyen::text end
            left join pc pr on pr.cle = 'produit:' || x.objet::text
           where (x.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin),
  dep as (select de.*, case when de.moyen = 'cheque' then 'banque' else de.moyen end tk
            from depenses de
           where de.valide_le is not null and de.annule_le is null and de.date_depense between p_debut and p_fin)
  -- encaissement : débit trésorerie / crédit produit ; remboursement : l'inverse
  select tj, jour, numero_recu, tc, tl, lib,
         case when sens = 'encaissement' then montant else 0 end, case when sens = 'remboursement' then montant else 0 end,
         pole_id, payeur_nom from pay
  union all
  select tj, jour, numero_recu, pcpt, pl, lib,
         case when sens = 'remboursement' then montant else 0 end, case when sens = 'encaissement' then montant else 0 end,
         pole_id, payeur_nom from pay
  union all
  -- dépôt en banque : débit banque (montant compté) / crédit caisse ou chèques à encaisser (attendu) ; l'écart en 658 / 758
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         (select compte from pc where cle = 'tresorerie:banque'), (select libelle from pc where cle = 'tresorerie:banque'),
         'Dépôt ' || case dp.moyen when 'especes' then 'd''espèces' else 'de chèques' end || coalesce(' – bordereau ' || dp.reference, ''),
         dp.montant_compte, 0::numeric, null::text, null::text
    from depots dp where dp.date_depot between p_debut and p_fin
  union all
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         (select compte from pc where cle = 'tresorerie:' || dp.moyen), (select libelle from pc where cle = 'tresorerie:' || dp.moyen),
         'Dépôt ' || case dp.moyen when 'especes' then 'd''espèces' else 'de chèques' end || coalesce(' – bordereau ' || dp.reference, ''),
         0::numeric, dp.montant_attendu, null, null
    from depots dp where dp.date_depot between p_debut and p_fin
  union all
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         case when dp.ecart < 0 then '658000' else '758000' end, case when dp.ecart < 0 then 'Charges diverses (écart de caisse)' else 'Produits divers (écart de caisse)' end,
         'Écart de dépôt' || coalesce(' – ' || dp.note, ''), case when dp.ecart < 0 then -dp.ecart else 0 end, case when dp.ecart > 0 then dp.ecart else 0 end, null, null
    from depots dp where dp.date_depot between p_debut and p_fin and dp.ecart <> 0
  union all
  -- dépenses validées : débit charge / crédit trésorerie (chèque émis = banque)
  select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), c.compte, c.libelle,
         de.libelle || coalesce(' – ' || de.fournisseur, ''), de.montant, 0::numeric, de.pole_id, de.fournisseur
    from dep de left join pc c on c.cle = 'charge:' || de.categorie left join pc t on t.cle = 'tresorerie:' || de.tk
  union all
  select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), t.compte, t.libelle,
         de.libelle || coalesce(' – ' || de.fournisseur, ''), 0::numeric, de.montant, de.pole_id, de.fournisseur
    from dep de left join pc t on t.cle = 'tresorerie:' || de.tk
  order by 2, 3, 7 desc, 4;
end $$;

-- ---------- 4. Rapport d'AG : dates au fuseau de Paris ----------
create or replace function rapport_ag(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_tresorerie() or est_gouvernement()) then raise exception 'Réservé au bureau'; end if;
  return finances_tableau(p_debut, p_fin) || jsonb_build_object(
    'equilibre', (select jsonb_build_object('debit', coalesce(sum(debit), 0), 'credit', coalesce(sum(credit), 0)) from export_comptable(p_debut, p_fin)),
    'produits_par_compte', coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
        select compte, libelle_compte, sum(credit) - sum(debit) s from export_comptable(p_debut, p_fin) where compte like '7%' group by 1, 2) z), '{}'),
    'charges_par_compte', coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
        select compte, libelle_compte, sum(debit) - sum(credit) s from export_comptable(p_debut, p_fin) where compte like '6%' group by 1, 2) z), '{}'),
    'membres', jsonb_build_object(
        'inscrits', (select count(*) from profils where charte_signee_le is not null),
        'nouveaux_sur_periode', (select count(*) from profils where (charte_signee_le at time zone 'Europe/Paris')::date between p_debut and p_fin),
        'cartes_actives', (select count(*) from profils where carte_valide(id)),
        'cotisants', (select count(*) from profils where formule = 'cotisant' and carte_valide(id)),
        'seniors', (select count(*) from profils where formule = 'senior' and carte_valide(id))),
    'activites', jsonb_build_object(
        'nombre', (select count(*) from evenements where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin),
        'participants', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.annulee_le is null and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'presents', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.pointe_le is not null and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id,'bureau'), n) from (select pole_id, count(*) n from evenements
                          where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}')),
    'demandes', coalesce((select jsonb_object_agg(coalesce(pole_id,'sans_pole'), jsonb_build_object('total', t, 'resolues', r)) from (
        select pole_id, count(*) t, count(*) filter (where statut in ('resolue','close')) r from demandes
         where (created_at at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}'));
end $$;

-- ---------- 5. Tableau du bureau : encaissé net du mois (Paris), espèces réellement à déposer ----------
create or replace function stats_gouvernement() returns json
language plpgsql stable security definer set search_path = public as $$
declare debut_mois timestamptz := date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  return json_build_object(
    'inscrits', (select count(*) from profils where charte_signee_le is not null),
    'sans_carte', (select count(*) from profils where charte_signee_le is not null and statut = 'sans_carte'),
    'cartes_valides', (select count(*) from profils p where carte_valide(p.id) and p.foyer_parent_id is null),
    'cotisants', (select count(*) from profils where formule = 'cotisant' and cotisation_a_jour_jusquau >= current_date),
    'seniors', (select count(*) from profils where formule = 'senior' and cotisation_a_jour_jusquau >= current_date),
    'demandes_ouvertes', (select count(*) from demandes where statut in ('nouvelle','prise_en_charge','en_cours')),
    'demandes_nouvelles', (select count(*) from demandes where statut = 'nouvelle'),
    'messages_7j', (select count(*) from messages where created_at > now() - interval '7 days'),
    'inscrits_evenements', (select coalesce(sum(i.nb_personnes),0) from inscriptions i join evenements e on e.id = i.evenement_id where e.debut > now() - interval '1 day'),
    'encaisse_mois', (select coalesce(sum(case when sens = 'remboursement' then -montant else montant end),0) from paiements where created_at >= debut_mois),
    'especes_a_deposer', (select coalesce(sum(case when sens = 'remboursement' then -montant else montant end),0) from paiements where moyen = 'especes' and depose_en_banque_le is null)
                       - (select coalesce(sum(montant),0) from depenses where moyen = 'especes' and depot_id is null and valide_le is not null and annule_le is null)
  );
end $$;
revoke all on function stats_gouvernement() from public, anon;
grant execute on function stats_gouvernement() to authenticated;
