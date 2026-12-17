-- Cotisation mensuelle : (1) par carte, échéancier HelloAsso de 12 mois ; (2) par virement permanent déclaré par le membre.
-- Les familles ne donnent jamais leur RIB au site : la carte est saisie chez HelloAsso, le virement se met en place dans leur banque.

alter table paiements_en_ligne add column if not exists echeances int not null default 1;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'paiements_en_ligne_echeances_chk') then
    alter table paiements_en_ligne add constraint paiements_en_ligne_echeances_chk check (echeances between 1 and 12);
  end if;
end $$;
alter table paiements_en_ligne add column if not exists fin_echeancier date;
-- Paiement pour un proche : le bénéficiaire (profil_id) reçoit le reçu et la carte, le payeur voit l'opération
alter table paiements_en_ligne add column if not exists payeur_id uuid references profils(id) on delete set null;
alter table paiements_en_ligne add column if not exists pour_libelle text;
drop policy if exists r_paiements_en_ligne on paiements_en_ligne;
create policy r_paiements_en_ligne on paiements_en_ligne for select using (profil_id = auth.uid() or payeur_id = auth.uid() or est_tresorerie());

-- Une ligne par mensualité réellement encaissée (identifiant du paiement HelloAsso : jamais deux reçus pour le même)
create table if not exists echeances_en_ligne (
  id uuid primary key default gen_random_uuid(),
  paiement_en_ligne_id uuid not null references paiements_en_ligne(id) on delete cascade,
  payment_id bigint not null unique,
  montant numeric(8,2) not null,
  numero_recu text,
  created_at timestamptz default now()
);
alter table echeances_en_ligne enable row level security;
drop policy if exists r_echeances_en_ligne on echeances_en_ligne;
create policy r_echeances_en_ligne on echeances_en_ligne for select using (
  est_tresorerie() or exists (select 1 from paiements_en_ligne l where l.id = paiement_en_ligne_id and l.profil_id = auth.uid()));

-- Le membre déclare avoir mis en place un virement permanent (simple information pour la trésorerie)
alter table profils add column if not exists virement_permanent_le date;

-- Ouvrir la cotisation mensuelle par carte (12 mensualités). Mêmes contrôles qu'un paiement simple.
create or replace function ouvrir_cotisation_mensuelle() returns jsonb
language plpgsql security definer set search_path = public as $$
declare prof profils; o jsonb; obj objet_paiement;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour payer en ligne.'; end if;
  select * into prof from profils where id = auth.uid();
  if exists (select 1 from paiements_en_ligne where profil_id = prof.id and echeances > 1 and statut = 'paye'
             and coalesce(fin_echeancier, current_date) >= current_date) then
    raise exception 'Votre cotisation mensuelle par carte est déjà en place. Pour la modifier ou l’arrêter, écrivez à la trésorerie.';
  end if;
  obj := case when prof.formule = 'senior' or (prof.formule_souhaitee = 'senior' and prof.declare_senior) then 'cotisation_senior' else 'cotisation_mensuelle' end;
  o := ouvrir_paiement_en_ligne(obj, null);
  update paiements_en_ligne set echeances = 12 where id = (o->>'id')::uuid and profil_id = prof.id;
  return o || jsonb_build_object('echeances', 12, 'objet', obj);
end $$;

-- Confirmation de l'intention : un échéancier est « en place » ; les reçus viennent mensualité par mensualité
create or replace function confirmer_paiement_en_ligne(p_intent bigint, p_order bigint, p_montant_cents int, p_ref uuid, p_jeton text) returns text
language plpgsql security definer set search_path = public as $$
declare l paiements_en_ligne; r paiements; secret text; st statut_carte; attendu int;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  select * into l from paiements_en_ligne where checkout_intent_id = p_intent for update;
  if l.id is null then raise exception 'Paiement inconnu.'; end if;
  if l.statut = 'paye' then return l.numero_recu; end if;            -- déjà traité (retour + notification)
  attendu := round(l.montant * 100)::int * l.echeances;
  if p_ref is distinct from l.id or p_montant_cents <> attendu then
    update paiements_en_ligne set statut = 'anomalie', order_id = p_order,
           anomalie = format('Référence %s / montant %s centimes reçus, %s attendus', p_ref, p_montant_cents, attendu)
     where id = l.id;
    return null;
  end if;
  if l.echeances > 1 then                                            -- échéancier : chaque mensualité aura son reçu
    update paiements_en_ligne set statut = 'paye', order_id = p_order, paye_le = now(),
           fin_echeancier = (current_date + make_interval(months => l.echeances - 1))::date where id = l.id;  -- date de la dernière mensualité
    return null;
  end if;
  r := _nouveau_paiement(l.profil_id, case when l.payeur_id is not null then nom_affiche(l.payeur_id) end, l.objet, l.montant, 'helloasso',
                         case when l.payeur_id is not null then 'Payé en ligne par ' || nom_affiche(l.payeur_id) else 'Paiement en ligne HelloAsso' end,
                         'HA-' || p_order, null, null, case when l.objet = 'don' then null else 'finances' end);
  update paiements set encaisse_par = null where id = r.id;
  select statut into st from profils where id = l.profil_id;
  perform set_config('dk.systeme', '1', true);
  if l.objet = 'carte' and st = 'suspendue' then
    null;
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

-- Une mensualité encaissée par HelloAsso (vérifiée côté serveur) : un reçu + un mois de cotisation. Rejouable sans doublon.
create or replace function confirmer_echeance(p_intent bigint, p_payment bigint, p_montant_cents int, p_jeton text) returns text
language plpgsql security definer set search_path = public as $$
declare l paiements_en_ligne; r paiements; secret text; deja text; n int;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  select * into l from paiements_en_ligne where checkout_intent_id = p_intent for update;
  if l.id is null or l.echeances <= 1 or l.statut <> 'paye' then return null; end if;
  select numero_recu into deja from echeances_en_ligne where payment_id = p_payment;
  if found then return deja; end if;
  if p_montant_cents <> round(l.montant * 100)::int then
    update paiements_en_ligne set anomalie = format('Mensualité %s : %s centimes reçus, %s attendus', p_payment, p_montant_cents, round(l.montant * 100))
     where id = l.id;
    return null;
  end if;
  select count(*) into n from echeances_en_ligne where paiement_en_ligne_id = l.id;
  if n >= l.echeances then return null; end if;
  r := _nouveau_paiement(l.profil_id, case when l.payeur_id is not null then nom_affiche(l.payeur_id) end, l.objet, l.montant, 'helloasso',
         format('Cotisation par carte, mensualité %s sur %s', n + 1, l.echeances)
           || case when l.payeur_id is not null then ', payée par ' || nom_affiche(l.payeur_id) else '' end,
         'HA-' || l.order_id || '-' || p_payment, null, null, 'finances');
  update paiements set encaisse_par = null where id = r.id;
  perform set_config('dk.systeme', '1', true);
  update profils set formule = case l.objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
         cotisation_a_jour_jusquau = (greatest(coalesce(cotisation_a_jour_jusquau, current_date), current_date) + interval '1 month')::date
   where id = l.profil_id;
  perform set_config('dk.systeme', '0', true);
  insert into echeances_en_ligne (paiement_en_ligne_id, payment_id, montant, numero_recu) values (l.id, p_payment, l.montant, r.numero_recu);
  if n = 0 then update paiements_en_ligne set numero_recu = r.numero_recu where id = l.id; end if;
  return r.numero_recu;
end $$;

-- Retrouver l'intention à partir d'une commande HelloAsso (notifications des mensualités suivantes)
create or replace function intention_de_la_commande(p_order bigint, p_jeton text) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare secret text;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  return (select checkout_intent_id from paiements_en_ligne where order_id = p_order);
end $$;

-- Le membre déclare (ou retire) son virement permanent
create or replace function declarer_virement_permanent(p_actif boolean) returns date
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  update profils set virement_permanent_le = case when p_actif then current_date end where id = auth.uid();
  return case when p_actif then current_date end;
end $$;

revoke all on function ouvrir_cotisation_mensuelle(), declarer_virement_permanent(boolean) from public, anon;
grant execute on function ouvrir_cotisation_mensuelle(), declarer_virement_permanent(boolean) to authenticated;
revoke all on function confirmer_echeance(bigint, bigint, int, text), intention_de_la_commande(bigint, text) from public;
grant execute on function confirmer_echeance(bigint, bigint, int, text), intention_de_la_commande(bigint, text) to anon, authenticated;

-- Coordonnées bancaires de l'organisation (affichées aux membres pour le virement permanent ; vides tant que le compte n'est pas ouvert)
insert into reglages (cle, valeur, libelle) values
  ('iban_dk', '', 'IBAN du compte de Diémé Kunda (virement permanent)'),
  ('bic_dk', '', 'BIC du compte de Diémé Kunda')
on conflict (cle) do nothing;


-- =====================================================================
--  Payer pour un proche (parent, oncle, tante…) : on le retrouve par son numéro de membre ET son nom de famille
-- =====================================================================
create or replace function _norm_nom(t text) returns text language sql immutable as $$
  select regexp_replace(lower(translate(coalesce(t, ''),
    'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
    'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), '[^a-z]', '', 'g');
$$;

create or replace function _proche(p_numero text, p_nom text) returns profils
language plpgsql stable security definer set search_path = public as $$
declare b profils;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  select * into b from profils where upper(numero_membre) = upper(btrim(coalesce(p_numero, '')));
  if b.id is null or _norm_nom(b.nom) = '' or _norm_nom(b.nom) <> _norm_nom(p_nom) then
    raise exception 'Aucun membre ne correspond à ce numéro et à ce nom. Recopiez-les depuis sa carte.';
  end if;
  if b.id = auth.uid() then raise exception 'C’est votre propre numéro : payez depuis votre carte, plus haut.'; end if;
  return b;
end $$;

create or replace function _senior_par_age(b profils) returns boolean language sql stable security definer set search_path = public as $$
  select b.formule = 'senior' or (b.date_naissance is not null
    and b.date_naissance <= current_date - make_interval(years => coalesce(_montant_reglage('age_senior'), 63)::int));
$$;

-- Ce que le payeur a besoin de savoir (prénom, initiale, état de la carte) : rien de plus
create or replace function trouver_proche(p_numero text, p_nom text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b profils;
begin
  b := _proche(p_numero, p_nom);
  return jsonb_build_object(
    'prenom', b.prenom, 'initiale', left(coalesce(b.nom, ''), 1), 'numero', b.numero_membre,
    'charte', b.charte_signee_le is not null, 'suspendue', b.statut = 'suspendue',
    'carte_valide', carte_valide(b.id), 'carte_jusquau', b.carte_valide_jusquau,
    'cotisation_jusquau', b.cotisation_a_jour_jusquau, 'senior', _senior_par_age(b),
    'tarif_carte', _montant_reglage('tarif_carte'),
    'tarif_cotisation', case when _senior_par_age(b) then _montant_reglage('tarif_senior') else _montant_reglage('tarif_cotisation') end,
    'plan_actif', exists (select 1 from paiements_en_ligne where profil_id = b.id and echeances > 1 and statut = 'paye'
                          and coalesce(fin_echeancier, current_date) >= current_date));
end $$;

create or replace function ouvrir_paiement_pour(p_numero text, p_nom text, p_objet objet_paiement, p_echeances int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b profils; moi profils; m numeric; lib text; obj objet_paiement := p_objet; n int := coalesce(p_echeances, 1); nouvel paiements_en_ligne; email text;
begin
  b := _proche(p_numero, p_nom);
  select * into moi from profils where id = auth.uid();
  if moi.charte_signee_le is null then raise exception 'Signez d’abord la charte pour payer depuis votre espace.'; end if;
  if b.statut = 'suspendue' then raise exception 'La carte de cette personne est suspendue : prenez contact avec le bureau.'; end if;
  if b.charte_signee_le is null then raise exception 'Cette personne doit d’abord signer la charte (l’accueil peut l’aider).'; end if;
  if n not in (1, 12) then raise exception 'Choix de paiement inconnu.'; end if;
  if obj = 'carte' then
    if n <> 1 then raise exception 'La carte se règle en une fois.'; end if;
    if b.statut = 'active' and b.carte_valide_jusquau > current_date + 30 then raise exception 'Sa carte est déjà active.'; end if;
    m := _montant_reglage('tarif_carte'); lib := 'Carte de membre Diémé Kunda (1 an)';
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

-- Le payeur rattache aussi l'intention (le bénéficiaire n'est pas connecté)
create or replace function attacher_checkout(p_id uuid, p_intent bigint, p_jeton text) returns void
language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  update paiements_en_ligne set checkout_intent_id = p_intent
   where id = p_id and (profil_id = auth.uid() or payeur_id = auth.uid()) and statut = 'en_attente' and checkout_intent_id is null;
  if not found then raise exception 'Paiement introuvable.'; end if;
end $$;

revoke all on function _norm_nom(text), _proche(text, text), _senior_par_age(profils) from public, anon, authenticated;
revoke all on function trouver_proche(text, text), ouvrir_paiement_pour(text, text, objet_paiement, int) from public, anon;
grant execute on function trouver_proche(text, text), ouvrir_paiement_pour(text, text, objet_paiement, int) to authenticated;
