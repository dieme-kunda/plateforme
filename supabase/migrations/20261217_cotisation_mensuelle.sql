-- Cotisation mensuelle : (1) par carte, échéancier HelloAsso de 12 mois ; (2) par virement permanent déclaré par le membre.
-- Les familles ne donnent jamais leur RIB au site : la carte est saisie chez HelloAsso, le virement se met en place dans leur banque.

alter table paiements_en_ligne add column if not exists echeances int not null default 1;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'paiements_en_ligne_echeances_chk') then
    alter table paiements_en_ligne add constraint paiements_en_ligne_echeances_chk check (echeances between 1 and 12);
  end if;
end $$;
alter table paiements_en_ligne add column if not exists fin_echeancier date;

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
  r := _nouveau_paiement(l.profil_id, null, l.objet, l.montant, 'helloasso', 'Paiement en ligne HelloAsso', 'HA-' || p_order, null, null,
                         case when l.objet = 'don' then null else 'finances' end);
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
  r := _nouveau_paiement(l.profil_id, null, l.objet, l.montant, 'helloasso',
         format('Cotisation par carte, mensualité %s sur %s', n + 1, l.echeances), 'HA-' || l.order_id || '-' || p_payment, null, null, 'finances');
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
