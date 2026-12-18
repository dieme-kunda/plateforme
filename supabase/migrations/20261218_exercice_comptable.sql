-- Exercice comptable (décisions du président, 18/12/2026)
--  1. Exercice clos au 31 décembre ; exercice 1 du 4 octobre 2026 au 31 décembre 2027.
--  2. La carte vaut jusqu'au 31/12 : payée avant le 1er octobre, jusqu'au 31/12 de l'année ;
--     payée à partir du 1er octobre, jusqu'au 31/12 de l'année suivante. Prix plein, pas de prorata.
--  3. Pas de délai de grâce : la carte expire le 31 décembre (réglage delai_grace_jours = 0).
--  4. Échéancier de la cotisation mensuelle : jusqu'en décembre seulement.
--  5. Fonds de solidarité : 50 % de toutes les cotisations (carte comprise) ; réserve de 30 %.
--  6. Rappels de renouvellement dans l'espace, le 1er octobre et le 1er décembre, datés.
--  7. Chaque reçu porte son exercice ; un exercice clos est verrouillé.

/* ---------- Exercices ---------- */
create table if not exists exercices (
  id serial primary key,
  libelle text not null,
  debut date not null,
  fin date not null,
  clos_le timestamptz,
  clos_par uuid references profils(id),
  unique (debut), check (fin > debut));
alter table exercices enable row level security;
drop policy if exists r_exercices on exercices;
create policy r_exercices on exercices for select to authenticated using (true);
insert into exercices (libelle, debut, fin) values ('Exercice 1 (2026-2027)', '2026-10-04', '2027-12-31') on conflict (debut) do nothing;

-- L'exercice d'une date (créé au besoin : une année civile après l'exercice 1)
create or replace function _exercice_de(d date) returns int language plpgsql security definer
set search_path to 'public', 'pg_temp' as $$
declare r int; a int := extract(year from d)::int;
begin
  select id into r from exercices where d between debut and fin order by debut limit 1;
  if r is not null then return r; end if;
  if d < date '2026-10-04' then select id into r from exercices order by debut limit 1; return r; end if;
  insert into exercices (libelle, debut, fin) values ('Exercice ' || a, make_date(a, 1, 1), make_date(a, 12, 31))
  on conflict (debut) do nothing;
  select id into r from exercices where d between debut and fin limit 1;
  return r;
end $$;

-- Fin de validité d'une carte payée le jour d : bascule au 1er octobre
create or replace function fin_carte(d date default current_date) returns date language sql immutable as $$
  select make_date(extract(year from d)::int + case when extract(month from d) >= 10 then 1 else 0 end, 12, 31);
$$;
grant execute on function fin_carte(date) to anon, authenticated;

/* ---------- Validité de la carte : plus de délai de grâce ---------- */
update reglages set valeur = '0', libelle = 'Jours de grâce après le 31 décembre (0 : la carte expire le 31 décembre)' where cle = 'delai_grace_jours';
update reglages set libelle = 'Carte d''adhésion, valable jusqu''au 31 décembre (payée à partir du 1er octobre : jusqu''au 31 décembre de l''année suivante)' where cle = 'tarif_carte';
insert into reglages (cle, valeur, libelle) values
  ('part_fonds_pct', '50', 'Part de chaque cotisation (carte et mensuelle) versée au fonds de solidarité (%)'),
  ('reserve_fonds_pct', '30', 'Réserve du fonds de solidarité à ne pas dépenser (%)')
on conflict (cle) do nothing;

create or replace function carte_valide(p uuid) returns boolean language sql stable security definer
set search_path to 'public', 'pg_temp' as $$
  select exists(
    select 1 from profils x
     where x.statut = 'active'
       and x.carte_valide_jusquau + coalesce(nullif((select valeur from reglages where cle = 'delai_grace_jours'), '')::int, 0) >= current_date
       and (x.id = p or (x.id = (select foyer_parent_id from profils where id = p) and est_mineur(p))));
$$;

/* ---------- Encaissement au guichet ---------- */
create or replace function encaisser(p_profil uuid, p_objet objet_paiement, p_montant numeric, p_moyen moyen_paiement, p_note text default null, p_reference text default null)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare r paiements; prof profils;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select * into prof from profils where id = p_profil;
  if p_profil is not null and prof.id is null then raise exception 'Membre introuvable'; end if;
  r := _nouveau_paiement(p_profil, case when p_profil is null then p_note end, p_objet, p_montant, p_moyen, p_note, p_reference, null, null,
                         case when p_objet in ('don','cagnotte') then null else 'finances' end);
  perform set_config('dk.systeme', '1', true);
  if p_objet = 'carte' then
    update profils set statut = 'active', carte_valide_jusquau = greatest(coalesce(carte_valide_jusquau, date '1900-01-01'), fin_carte(current_date)),
           formule = coalesce(formule_souhaitee, formule, 'carte_seule') where id = p_profil;
  elsif p_objet in ('cotisation_mensuelle','cotisation_senior') then
    update profils set formule = case p_objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
           cotisation_a_jour_jusquau = (greatest(coalesce(cotisation_a_jour_jusquau, current_date), current_date) + interval '1 month')::date
     where id = p_profil;
  end if;
  perform set_config('dk.systeme', '0', true);
  return r.numero_recu;
end $$;

/* ---------- Paiement en ligne confirmé ---------- */
create or replace function confirmer_paiement_en_ligne(p_intent bigint, p_order bigint, p_montant_cents integer, p_ref uuid, p_jeton text)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare l paiements_en_ligne; r paiements; secret text; st statut_carte; attendu int;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  select * into l from paiements_en_ligne where checkout_intent_id = p_intent for update;
  if l.id is null then raise exception 'Paiement inconnu.'; end if;
  if l.statut = 'paye' then return l.numero_recu; end if;
  attendu := round(l.montant * 100)::int * l.echeances;
  if p_ref is distinct from l.id or p_montant_cents <> attendu then
    update paiements_en_ligne set statut = 'anomalie', order_id = p_order,
           anomalie = format('Référence %s / montant %s centimes reçus, %s attendus', p_ref, p_montant_cents, attendu)
     where id = l.id;
    return null;
  end if;
  if l.echeances > 1 then
    update paiements_en_ligne set statut = 'paye', order_id = p_order, paye_le = now(),
           fin_echeancier = least((current_date + make_interval(months => l.echeances - 1))::date, make_date(extract(year from current_date)::int, 12, 31))
     where id = l.id;
    return null;
  end if;
  r := _nouveau_paiement(l.profil_id,
         coalesce(l.donateur_nom, case when l.payeur_id is not null then nom_affiche(l.payeur_id) end), l.objet, l.montant, 'helloasso',
         case when l.objet = 'cagnotte' then 'Don en ligne à une cagnotte'
              when l.payeur_id is not null then 'Payé en ligne par ' || nom_affiche(l.payeur_id) else 'Paiement en ligne HelloAsso' end,
         'HA-' || p_order, null, null, case when l.objet = 'don' then null when l.objet = 'cagnotte' then 'solidarite' else 'finances' end);
  update paiements set encaisse_par = null, cagnotte_id = l.cagnotte_id, enveloppe = l.enveloppe where id = r.id;
  select statut into st from profils where id = l.profil_id;
  perform set_config('dk.systeme', '1', true);
  if l.objet = 'carte' and st = 'suspendue' then
    null;
  elsif l.objet = 'carte' then
    update profils set statut = 'active',
           carte_valide_jusquau = greatest(coalesce(carte_valide_jusquau, date '1900-01-01'), fin_carte(current_date)),
           formule = coalesce(formule_souhaitee, formule, 'carte_seule') where id = l.profil_id;
  elsif l.objet in ('cotisation_mensuelle','cotisation_senior') then
    update profils set formule = case l.objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
           cotisation_a_jour_jusquau = (greatest(coalesce(cotisation_a_jour_jusquau, current_date), current_date) + interval '1 month')::date
     where id = l.profil_id;
  end if;
  perform set_config('dk.systeme', '0', true);
  update paiements_en_ligne set statut = 'paye', order_id = p_order, numero_recu = r.numero_recu, paye_le = now() where id = l.id;
  return r.numero_recu;
end $$;

/* ---------- Ouverture d'un paiement en ligne : renouvellement dès le 1er octobre ---------- */
create or replace function _libelle_carte(d date default current_date) returns text language sql immutable as $$
  select 'Carte de membre Diémé Kunda, valable jusqu''au 31/12/' || extract(year from fin_carte(d))::int;
$$;
create or replace function _message_carte_active(fin date) returns text language sql immutable as $$
  select format('valable jusqu’au %s. Le renouvellement ouvre le 1er octobre.', to_char(fin, 'DD/MM/YYYY'));
$$;

create or replace function ouvrir_paiement_en_ligne(p_objet objet_paiement, p_montant numeric default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare prof profils; m numeric; lib text; nouvel paiements_en_ligne; email text; age_min int;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour payer en ligne.'; end if;
  select * into prof from profils where id = auth.uid();
  if prof.statut = 'suspendue' then raise exception 'Votre carte est suspendue : prenez contact avec le bureau.'; end if;
  if p_objet in ('carte','cotisation_mensuelle','cotisation_senior') and prof.charte_signee_le is null then
    raise exception 'Signez d’abord la charte pour recevoir votre carte de membre.';
  end if;
  if p_objet = 'carte' then
    if prof.statut = 'active' and prof.carte_valide_jusquau >= fin_carte(current_date) then
      raise exception 'Votre carte est déjà %', _message_carte_active(prof.carte_valide_jusquau);
    end if;
    if exists(select 1 from paiements_en_ligne where profil_id = prof.id and objet = 'carte' and statut = 'paye' and paye_le > now() - interval '30 days') then
      raise exception 'Votre carte vient d’être payée : elle s’active dans quelques instants.';
    end if;
    m := _montant_reglage('tarif_carte'); lib := _libelle_carte();
  elsif p_objet = 'cotisation_mensuelle' then
    if not carte_valide(prof.id) then raise exception 'Activez d’abord votre carte.'; end if;
    if prof.formule = 'senior' then raise exception 'Votre formule est la cotisation senior.'; end if;
    m := _montant_reglage('tarif_cotisation'); lib := 'Cotisation mensuelle Diémé Kunda';
  elsif p_objet = 'cotisation_senior' then
    if not carte_valide(prof.id) then raise exception 'Activez d’abord votre carte.'; end if;
    age_min := coalesce(_montant_reglage('age_senior'), 63)::int;
    if not (prof.formule = 'senior' or (prof.formule_souhaitee = 'senior' and prof.declare_senior)) then
      raise exception 'La cotisation senior se choisit dans votre fiche.';
    end if;
    if prof.date_naissance is null or prof.date_naissance > current_date - make_interval(years => age_min) then
      raise exception 'La cotisation senior est réservée aux membres de % ans et plus.', age_min;
    end if;
    m := _montant_reglage('tarif_senior'); lib := 'Cotisation senior Diémé Kunda';
  elsif p_objet = 'don' then
    if p_montant is null or p_montant < 1 or p_montant > 5000 then raise exception 'Indiquez un don entre 1 € et 5 000 €.'; end if;
    m := round(p_montant, 2); lib := 'Don à Diémé Kunda';
  else
    raise exception 'Ce paiement ne se fait pas en ligne.';
  end if;
  if m is null or m <= 0 then raise exception 'Le montant n’est pas encore réglé dans les réglages.'; end if;
  insert into paiements_en_ligne (profil_id, objet, montant) values (prof.id, p_objet, m) returning * into nouvel;
  select u.email into email from auth.users u where u.id = prof.id;
  return jsonb_build_object('id', nouvel.id, 'montant', m, 'libelle', lib, 'prenom', prof.prenom, 'nom', prof.nom, 'email', email);
end $$;

-- Mois restants jusqu'en décembre, mois en cours compris (décembre : 1)
create or replace function mois_jusqu_a_decembre(d date default current_date) returns int language sql immutable as $$
  select 13 - extract(month from d)::int;
$$;
grant execute on function mois_jusqu_a_decembre(date) to anon, authenticated;

create or replace function ouvrir_cotisation_mensuelle() returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare prof profils; o jsonb; obj objet_paiement; n int := mois_jusqu_a_decembre();
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour payer en ligne.'; end if;
  select * into prof from profils where id = auth.uid();
  if exists (select 1 from paiements_en_ligne where profil_id = prof.id and echeances > 1 and statut = 'paye'
             and coalesce(fin_echeancier, current_date) >= current_date) then
    raise exception 'Votre cotisation mensuelle par carte est déjà en place. Pour la modifier ou l’arrêter, écrivez à la trésorerie.';
  end if;
  obj := case when prof.formule = 'senior' or (prof.formule_souhaitee = 'senior' and prof.declare_senior) then 'cotisation_senior' else 'cotisation_mensuelle' end;
  o := ouvrir_paiement_en_ligne(obj, null);
  update paiements_en_ligne set echeances = n where id = (o->>'id')::uuid and profil_id = prof.id;
  return o || jsonb_build_object('echeances', n, 'objet', obj);
end $$;

create or replace function ouvrir_paiement_pour(p_numero text, p_nom text, p_objet objet_paiement, p_echeances integer default 1)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare b profils; moi profils; m numeric; lib text; obj objet_paiement := p_objet; n int := coalesce(p_echeances, 1); nouvel paiements_en_ligne; email text;
begin
  b := _proche(p_numero, p_nom);
  select * into moi from profils where id = auth.uid();
  if moi.charte_signee_le is null then raise exception 'Signez d’abord la charte pour payer depuis votre espace.'; end if;
  if b.statut = 'suspendue' then raise exception 'La carte de cette personne est suspendue : prenez contact avec le bureau.'; end if;
  if b.charte_signee_le is null then raise exception 'Cette personne doit d’abord signer la charte (l’accueil peut l’aider).'; end if;
  if n not in (1, 12) then raise exception 'Choix de paiement inconnu.'; end if;
  -- « chaque mois » : jusqu'en décembre seulement
  if n > 1 then n := mois_jusqu_a_decembre(); end if;
  if obj = 'carte' then
    if n <> 1 then raise exception 'La carte se règle en une fois.'; end if;
    if b.statut = 'active' and b.carte_valide_jusquau >= fin_carte(current_date) then
      raise exception 'Sa carte est déjà %', _message_carte_active(b.carte_valide_jusquau);
    end if;
    m := _montant_reglage('tarif_carte'); lib := _libelle_carte();
  elsif obj in ('cotisation_mensuelle', 'cotisation_senior') then
    if not carte_valide(b.id) then raise exception 'Sa carte n’est pas encore active : payez d’abord sa carte.'; end if;
    obj := case when _senior_par_age(b) then 'cotisation_senior' else 'cotisation_mensuelle' end;
    m := _montant_reglage(case when obj = 'cotisation_senior' then 'tarif_senior' else 'tarif_cotisation' end);
    lib := case when obj = 'cotisation_senior' then 'Cotisation senior Diémé Kunda' else 'Cotisation mensuelle Diémé Kunda' end;
    if n > 1 and exists (select 1 from paiements_en_ligne where profil_id = b.id and echeances > 1 and statut = 'paye'
                         and coalesce(fin_echeancier, current_date) >= current_date) then
      raise exception 'Sa cotisation par carte est déjà en place.';
    end if;
  else
    raise exception 'Ce paiement ne se fait pas pour un proche.';
  end if;
  if m is null or m <= 0 then raise exception 'Le montant n’est pas encore réglé dans les réglages.'; end if;
  insert into paiements_en_ligne (profil_id, payeur_id, pour_libelle, objet, montant, echeances)
  values (b.id, moi.id, btrim(coalesce(b.prenom, '') || ' ' || coalesce(b.nom, '')), obj, m, n) returning * into nouvel;
  select u.email into email from auth.users u where u.id = moi.id;
  return jsonb_build_object('id', nouvel.id, 'montant', m, 'echeances', n,
    'libelle', lib || ' pour ' || coalesce(b.prenom, '') || ' ' || left(coalesce(b.nom, ''), 1) || '.',
    'prenom', moi.prenom, 'nom', moi.nom, 'email', email);
end $$;

/* ---------- Reprise des cartes déjà payées : toutes jusqu'au 31/12/2027 (personne n'y perd) ---------- */
select set_config('dk.systeme', '1', true);
update profils set carte_valide_jusquau = date '2027-12-31'
 where carte_valide_jusquau is not null and carte_valide_jusquau < date '2027-12-31' and statut = 'active';
select set_config('dk.systeme', '0', true);

/* ---------- Chaque reçu porte son exercice ---------- */
alter table paiements add column if not exists exercice_id int references exercices(id);
alter table depenses add column if not exists exercice_id int references exercices(id);
update paiements set exercice_id = _exercice_de(created_at::date) where exercice_id is null;
update depenses set exercice_id = _exercice_de(date_depense) where exercice_id is null;

-- Verrou : rien ne s'écrit, ne se modifie ni ne s'efface dans un exercice clos
create or replace function exercice_verrou() returns trigger language plpgsql security definer
set search_path to 'public', 'pg_temp' as $$
declare d date; ex int;
begin
  if tg_op <> 'DELETE' then
    -- deux branches séparées : new.date_depense n'existe pas sur paiements
    if tg_table_name = 'depenses' then d := new.date_depense; else d := coalesce(new.created_at, now())::date; end if;
    ex := _exercice_de(d);
    if exists(select 1 from exercices where id = ex and clos_le is not null) then
      raise exception 'L’exercice de cette date est clos : corrigez par une nouvelle écriture sur l’exercice en cours.';
    end if;
    new.exercice_id := ex;
  end if;
  if tg_op <> 'INSERT' and exists(select 1 from exercices where id = old.exercice_id and clos_le is not null) then
    raise exception 'Cette écriture appartient à un exercice clos : corrigez par une nouvelle écriture sur l’exercice en cours.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists t_exercice_paiements on paiements;
create trigger t_exercice_paiements before insert or update or delete on paiements for each row execute function exercice_verrou();
drop trigger if exists t_exercice_depenses on depenses;
create trigger t_exercice_depenses before insert or update or delete on depenses for each row execute function exercice_verrou();

create or replace function clore_exercice(p_id int) returns void language plpgsql security definer
set search_path to 'public', 'pg_temp' as $$
declare e exercices;
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  select * into e from exercices where id = p_id for update;
  if e.id is null then raise exception 'Exercice introuvable.'; end if;
  if e.clos_le is not null then raise exception 'Cet exercice est déjà clos.'; end if;
  if e.fin >= current_date then raise exception 'On ne clôt un exercice qu’après sa dernière journée (%).', to_char(e.fin, 'DD/MM/YYYY'); end if;
  if exists(select 1 from paiements where exercice_id = e.id and moyen in ('especes','cheque') and depose_en_banque_le is null and sens = 'encaissement') then
    raise exception 'Des espèces ou des chèques de cet exercice ne sont pas encore déposés en banque.';
  end if;
  update exercices set clos_le = now(), clos_par = auth.uid() where id = e.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'clore_exercice', 'exercice', e.id::text, jsonb_build_object('libelle', e.libelle));
end $$;

create or replace function liste_exercices() returns table(id int, libelle text, debut date, fin date, clos_le timestamptz, en_cours boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select e.id, e.libelle, e.debut, e.fin, e.clos_le, current_date between e.debut and e.fin from exercices e
   where e.debut <= current_date order by e.debut desc;
$$;

/* ---------- Fonds de solidarité ---------- */
create or replace function etat_fonds(p_debut date, p_fin date) returns jsonb language plpgsql stable security definer
set search_path to 'public', 'pg_temp' as $$
declare part numeric := coalesce(nullif((select valeur from reglages where cle = 'part_fonds_pct'), '')::numeric, 50) / 100;
        reserve numeric := coalesce(nullif((select valeur from reglages where cle = 'reserve_fonds_pct'), '')::numeric, 30) / 100;
        cot_periode numeric; cot_total numeric; aides_periode numeric; aides_total numeric; solde numeric;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select coalesce(sum(case when sens = 'remboursement' then -montant else montant end) filter (where created_at::date between p_debut and p_fin), 0),
         coalesce(sum(case when sens = 'remboursement' then -montant else montant end) filter (where created_at::date <= p_fin), 0)
    into cot_periode, cot_total
    from paiements where objet in ('carte','cotisation_mensuelle','cotisation_senior');
  select coalesce(sum(montant) filter (where date_depense between p_debut and p_fin), 0), coalesce(sum(montant) filter (where date_depense <= p_fin), 0)
    into aides_periode, aides_total
    from depenses where categorie = 'aides' and valide_le is not null and annule_le is null;
  solde := round(cot_total * part, 2) - aides_total;
  return jsonb_build_object(
    'part_pct', part * 100, 'reserve_pct', reserve * 100,
    'cotisations_periode', cot_periode, 'entrees_periode', round(cot_periode * part, 2), 'aides_periode', aides_periode,
    'entrees_total', round(cot_total * part, 2), 'aides_total', aides_total, 'solde', solde,
    'reserve', round(greatest(solde, 0) * reserve, 2), 'disponible', round(solde - greatest(solde, 0) * reserve, 2));
end $$;

/* ---------- Rappels de renouvellement (dans l'espace, datés) ---------- */
create table if not exists rappels_carte (
  profil_id uuid not null references profils(id) on delete cascade,
  annee int not null,
  rappel text not null check (rappel in ('1er_octobre','1er_decembre')),
  vu_le timestamptz not null default now(),
  primary key (profil_id, annee, rappel));
alter table rappels_carte enable row level security;
drop policy if exists r_rappels_carte on rappels_carte;
create policy r_rappels_carte on rappels_carte for select to authenticated using (profil_id = auth.uid() or est_tresorerie());

-- Appelée par l'espace : renvoie le rappel à afficher et en garde la date (preuve)
create or replace function mon_rappel_carte() returns jsonb language plpgsql security definer
set search_path to 'public', 'pg_temp' as $$
declare prof profils; a int := extract(year from current_date)::int; r text;
begin
  select * into prof from profils where id = auth.uid();
  if prof.id is null or prof.statut <> 'active' or extract(month from current_date) < 10
     or prof.carte_valide_jusquau is distinct from make_date(a, 12, 31) then return null; end if;
  r := case when extract(month from current_date) = 12 then '1er_decembre' else '1er_octobre' end;
  insert into rappels_carte (profil_id, annee, rappel) values (prof.id, a, r) on conflict do nothing;
  return jsonb_build_object('rappel', r, 'fin', prof.carte_valide_jusquau, 'nouvelle_fin', fin_carte(current_date));
end $$;

-- Bureau : cartes de l'année qui expirent ou ont expiré sans renouvellement
create or replace function cartes_a_renouveler(p_annee int default null)
returns table(id uuid, nom text, numero text, telephone text, fin date, rappel_octobre timestamptz, rappel_decembre timestamptz)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare a int := coalesce(p_annee, extract(year from current_date)::int);
begin
  if not (est_tresorerie() or est_gouvernement()) then raise exception 'Réservé au bureau'; end if;
  return query
    select p.id, nom_affiche(p.id), p.numero_membre, p.telephone, p.carte_valide_jusquau,
           (select vu_le from rappels_carte r where r.profil_id = p.id and r.annee = a and r.rappel = '1er_octobre'),
           (select vu_le from rappels_carte r where r.profil_id = p.id and r.annee = a and r.rappel = '1er_decembre')
      from profils p
     where p.carte_valide_jusquau = make_date(a, 12, 31) and p.statut <> 'suspendue'
     order by p.nom, p.prenom;
end $$;

grant execute on function liste_exercices(), clore_exercice(int), etat_fonds(date, date), mon_rappel_carte(), cartes_a_renouveler(int) to authenticated;
revoke all on function _exercice_de(date) from public, anon, authenticated;
