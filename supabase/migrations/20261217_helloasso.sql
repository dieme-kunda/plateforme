-- Paiement en ligne HelloAsso (Checkout) : carte, cotisations, dons.
-- Le site crée une intention de paiement, HelloAsso encaisse, puis le site vérifie auprès de HelloAsso
-- (retour du membre ou notification) avant d'écrire le reçu. Rien n'est écrit sur la seule parole du navigateur.

create table if not exists paiements_en_ligne (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid references profils(id) on delete set null,
  objet objet_paiement not null check (objet in ('carte','cotisation_mensuelle','cotisation_senior','don')),
  montant numeric(8,2) not null check (montant > 0),
  statut text not null default 'en_attente' check (statut in ('en_attente','paye','echoue','anomalie')),
  anomalie text,
  checkout_intent_id bigint unique,
  order_id bigint,
  numero_recu text,
  created_at timestamptz default now(),
  paye_le timestamptz
);
alter table paiements_en_ligne enable row level security;
drop policy if exists r_paiements_en_ligne on paiements_en_ligne;
create policy r_paiements_en_ligne on paiements_en_ligne for select using (profil_id = auth.uid() or est_tresorerie());
-- Aucune écriture directe : tout passe par les fonctions ci-dessous.

-- Secrets internes (jamais lisibles par l'API : aucune règle d'accès)
create table if not exists secrets_internes (cle text primary key, valeur text not null);
alter table secrets_internes enable row level security;
revoke all on secrets_internes from anon, authenticated;

-- Montant lu dans les réglages (« 30 € par an » -> 30)
create or replace function _montant_reglage(p_cle text) returns numeric
language sql stable security definer set search_path = public as $$
  select nullif(replace(substring(valeur from '([0-9]+(?:[.,][0-9]+)?)'), ',', '.'), '')::numeric from reglages where cle = p_cle;
$$;

-- 1. Le membre ouvre un paiement : la base fixe le montant (jamais le navigateur, sauf le don)
create or replace function ouvrir_paiement_en_ligne(p_objet objet_paiement, p_montant numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare prof profils; m numeric; lib text; nouvel paiements_en_ligne; email text; age_min int;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour payer en ligne.'; end if;
  select * into prof from profils where id = auth.uid();
  if prof.statut = 'suspendue' then raise exception 'Votre carte est suspendue : prenez contact avec le bureau.'; end if;
  if p_objet in ('carte','cotisation_mensuelle','cotisation_senior') and prof.charte_signee_le is null then
    raise exception 'Signez d’abord la charte pour recevoir votre carte de membre.';
  end if;
  if p_objet = 'carte' then
    if prof.statut = 'active' and prof.carte_valide_jusquau > current_date + 30 then raise exception 'Votre carte est déjà active.'; end if;
    if exists(select 1 from paiements_en_ligne where profil_id = prof.id and objet = 'carte' and statut = 'paye' and paye_le > now() - interval '30 days') then
      raise exception 'Votre carte vient d’être payée : elle s’active dans quelques instants.';
    end if;
    m := _montant_reglage('tarif_carte'); lib := 'Carte de membre Diémé Kunda (1 an)';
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

-- 2. Le serveur rattache l'intention HelloAsso au paiement du membre
create or replace function attacher_checkout(p_id uuid, p_intent bigint, p_jeton text) returns void
language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  update paiements_en_ligne set checkout_intent_id = p_intent
   where id = p_id and profil_id = auth.uid() and statut = 'en_attente' and checkout_intent_id is null;
  if not found then raise exception 'Paiement introuvable.'; end if;
end $$;

-- 3. Le serveur confirme, après vérification auprès de HelloAsso (protégé par un jeton connu du seul serveur)
create or replace function confirmer_paiement_en_ligne(p_intent bigint, p_order bigint, p_montant_cents int, p_ref uuid, p_jeton text) returns text
language plpgsql security definer set search_path = public as $$
declare l paiements_en_ligne; r paiements; secret text; st statut_carte;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  select * into l from paiements_en_ligne where checkout_intent_id = p_intent for update;
  if l.id is null then raise exception 'Paiement inconnu.'; end if;
  if l.statut = 'paye' then return l.numero_recu; end if;            -- déjà traité (retour + notification)
  if p_ref is distinct from l.id or p_montant_cents <> round(l.montant * 100) then
    update paiements_en_ligne set statut = 'anomalie', order_id = p_order,
           anomalie = format('Référence %s / montant %s centimes reçus, %s attendus', p_ref, p_montant_cents, round(l.montant * 100))
     where id = l.id;
    return null;                                                     -- visible par la trésorerie, rien n'est activé
  end if;
  r := _nouveau_paiement(l.profil_id, null, l.objet, l.montant, 'helloasso', 'Paiement en ligne HelloAsso', 'HA-' || p_order, null, null,
                         case when l.objet = 'don' then null else 'finances' end);
  update paiements set encaisse_par = null where id = r.id;           -- payé en ligne : personne n'a encaissé à la main
  select statut into st from profils where id = l.profil_id;
  perform set_config('dk.systeme', '1', true);
  if l.objet = 'carte' and st = 'suspendue' then
    null;                                                            -- carte suspendue : le reçu est écrit, le bureau décide
  elsif l.objet = 'carte' then
    update profils set statut = 'active',
           carte_valide_jusquau = (greatest(coalesce(carte_valide_jusquau, current_date), current_date) + interval '12 months')::date,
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

-- Retrouver l'intention à partir de notre référence (notification HelloAsso), même protection
create or replace function intention_du_paiement(p_ref uuid, p_jeton text) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare secret text;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  return (select checkout_intent_id from paiements_en_ligne where id = p_ref);
end $$;

revoke all on function _montant_reglage(text) from public, anon, authenticated;
revoke all on function ouvrir_paiement_en_ligne(objet_paiement, numeric) from public, anon;
grant execute on function ouvrir_paiement_en_ligne(objet_paiement, numeric) to authenticated;
revoke all on function attacher_checkout(uuid, bigint, text), confirmer_paiement_en_ligne(bigint, bigint, int, uuid, text), intention_du_paiement(uuid, text) from public;
grant execute on function attacher_checkout(uuid, bigint, text), confirmer_paiement_en_ligne(bigint, bigint, int, uuid, text), intention_du_paiement(uuid, text) to anon, authenticated;

-- Équipe : seuls les membres ayant signé la charte sont nommés ; nommer un responsable ou un adjoint remplace l'ancien titulaire
create or replace function nommer_au_pole(p_profil uuid, p_pole text, p_fonction fonction_pole) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (est_gouvernement() or (dirige_le_pole(p_pole) and p_fonction in ('charge_mission','jeune_releve'))) then
    raise exception 'Vous ne pouvez pas nommer à ce poste. Le gouvernement nomme les responsables et les adjoints.';
  end if;
  if not exists(select 1 from profils where id = p_profil) then raise exception 'Membre introuvable.'; end if;
  if not exists(select 1 from profils where id = p_profil and charte_signee_le is not null) then
    raise exception 'Cette personne n’a pas encore sa carte de membre : elle doit d’abord signer la charte depuis son espace.';
  end if;
  if not exists(select 1 from poles where id = p_pole) then raise exception 'Pôle introuvable.'; end if;
  if p_fonction in ('responsable','adjoint') then
    update pole_membres set fonction = 'charge_mission' where pole_id = p_pole and fonction = p_fonction and profil_id <> p_profil;
  end if;
  insert into pole_membres (pole_id, profil_id, fonction) values (p_pole, p_profil, p_fonction)
  on conflict (pole_id, profil_id) do update set fonction = excluded.fonction;
  select count(*) into n from pole_membres where profil_id = p_profil;
  return jsonb_build_object('ok', true, 'nb_postes', n);
end $$;
grant execute on function nommer_au_pole(uuid, text, fonction_pole) to authenticated;
-- Le jeton « helloasso_rapprochement » est inséré à part (jamais dans ce dépôt public) et copié dans Vercel.
