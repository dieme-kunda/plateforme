-- =====================================================================
--  A. Actualités : rubriques et fiches (une vraie page par actualité)
-- =====================================================================
alter table publications add column if not exists rubrique text not null default 'information';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'publications_rubrique_chk') then
    alter table publications add constraint publications_rubrique_chk check (rubrique in ('evenement','cours','information','carnet','appel'));
  end if;
end $$;
alter table publications add column if not exists slug text;
create unique index if not exists publications_slug_key on publications(slug);

create or replace function _publications_slug() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.slug is null or btrim(new.slug) = '' then
    new.slug := trim(both '-' from left(regexp_replace(lower(extensions.unaccent(coalesce(new.titre, 'actualite'))), '[^a-z0-9]+', '-', 'g'), 60))
                || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5);
  end if;
  return new;
end $$;
drop trigger if exists publications_slug on publications;
create trigger publications_slug before insert or update on publications for each row execute function _publications_slug();
update publications set slug = null where slug is null;   -- remplit les adresses des actualités existantes

-- Rubriques des exemples « Essai »
update publications set rubrique = 'cours'  where titre like 'Essai · Nouveau : les cours du soir%';
update publications set rubrique = 'carnet' where titre like 'Essai · Carnet%';
update publications set rubrique = 'appel'  where titre like 'Essai · Appel aux dons%';

-- =====================================================================
--  B. Cagnottes de recueillement (décès) : trois enveloppes, un référent membre,
--     chaque sortie d'argent validée par le président ET le trésorier
-- =====================================================================
create table if not exists cagnottes (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  titre text not null check (char_length(titre) between 3 and 140),
  texte text check (char_length(texte) <= 3000),
  publication_id uuid references publications(id) on delete set null,
  referent_id uuid not null references profils(id),
  public boolean not null default false,          -- lien partageable hors membres (famille, village, amis)
  statut text not null default 'ouverte' check (statut in ('ouverte','close')),
  ouverte_le timestamptz not null default now(),
  close_le timestamptz,
  cree_par uuid references profils(id) on delete set null
);
alter table cagnottes enable row level security;
drop policy if exists r_cagnottes on cagnottes;
create policy r_cagnottes on cagnottes for select using (public or a_signe_charte() or est_gouvernement() or est_tresorerie());

alter table paiements add column if not exists cagnotte_id uuid references cagnottes(id) on delete restrict;
alter table paiements add column if not exists enveloppe text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'paiements_enveloppe_chk') then
    alter table paiements add constraint paiements_enveloppe_chk check (enveloppe is null or enveloppe in ('courses','obseques','apres'));
  end if;
end $$;

create table if not exists cagnotte_sorties (
  id uuid primary key default gen_random_uuid(),
  cagnotte_id uuid not null references cagnottes(id) on delete restrict,
  enveloppe text not null check (enveloppe in ('courses','obseques','apres')),
  montant numeric(10,2) not null check (montant > 0),
  mode text not null check (mode in ('facture','virement_referent')),
  beneficiaire text not null check (char_length(beneficiaire) between 2 and 160),
  motif text check (char_length(motif) <= 500),
  demande_par uuid references profils(id) on delete set null,
  demande_le timestamptz not null default now(),
  president_par uuid references profils(id) on delete set null, president_le timestamptz,
  tresorier_par uuid references profils(id) on delete set null, tresorier_le timestamptz,
  statut text not null default 'a_valider' check (statut in ('a_valider','validee','payee','refusee')),
  refus_motif text,
  paye_le timestamptz, paye_par uuid references profils(id) on delete set null
);
alter table cagnotte_sorties enable row level security;
drop policy if exists r_cagnotte_sorties on cagnotte_sorties;
create policy r_cagnotte_sorties on cagnotte_sorties for select using (
  est_gouvernement() or est_tresorerie() or exists (select 1 from cagnottes c where c.id = cagnotte_id and c.referent_id = auth.uid()));

-- Paiements en ligne : un don à une cagnotte peut venir d'une personne sans compte (lien partagé)
alter table paiements_en_ligne drop constraint if exists paiements_en_ligne_objet_check;
alter table paiements_en_ligne add constraint paiements_en_ligne_objet_check
  check (objet in ('carte','cotisation_mensuelle','cotisation_senior','don','cagnotte'));
alter table paiements_en_ligne add column if not exists cagnotte_id uuid references cagnottes(id) on delete restrict;
alter table paiements_en_ligne add column if not exists enveloppe text;
alter table paiements_en_ligne add column if not exists donateur_nom text;
alter table paiements_en_ligne add column if not exists donateur_email text;

create or replace function _peut_gerer_cagnottes() returns boolean language sql stable security definer set search_path = public as $$
  select est_gouvernement() or est_tresorerie() or dirige_le_pole('solidarite');
$$;

-- Ouvrir une cagnotte : le référent est obligatoirement un membre (numéro de membre + charte signée)
create or replace function creer_cagnotte(p_titre text, p_texte text, p_numero_referent text, p_publication uuid default null, p_public boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare r profils; s text;
begin
  if not _peut_gerer_cagnottes() then raise exception 'Réservé au gouvernement, à la trésorerie et au pôle Solidarité.'; end if;
  select * into r from profils where upper(numero_membre) = upper(btrim(coalesce(p_numero_referent, '')));
  if r.id is null then raise exception 'Aucun membre ne porte ce numéro. Le référent de la famille doit être membre.'; end if;
  if r.charte_signee_le is null then raise exception 'Le référent doit avoir signé la charte pour être membre.'; end if;
  s := trim(both '-' from left(regexp_replace(lower(extensions.unaccent(coalesce(p_titre, 'cagnotte'))), '[^a-z0-9]+', '-', 'g'), 50))
       || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5);
  insert into cagnottes (slug, titre, texte, publication_id, referent_id, public, cree_par)
  values (s, btrim(p_titre), nullif(btrim(coalesce(p_texte, '')), ''), p_publication, r.id, coalesce(p_public, false), auth.uid());
  return s;
end $$;

-- État d'une cagnotte (totaux par enveloppe) : lisible par les membres, et par tous si elle est publique
create or replace function cagnotte_etat(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c cagnottes; ref profils; env jsonb; gerer boolean;
begin
  select * into c from cagnottes where slug = p_slug;
  if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
  gerer := _peut_gerer_cagnottes();
  if not (c.public or a_signe_charte() or gerer) then raise exception 'Cette cagnotte est réservée aux membres.'; end if;
  select * into ref from profils where id = c.referent_id;
  select jsonb_agg(jsonb_build_object(
      'cle', e.cle,
      'recu', coalesce((select sum(case when p.sens = 'remboursement' then -p.montant else p.montant end) from paiements p where p.cagnotte_id = c.id and p.enveloppe = e.cle), 0),
      'nb', (select count(*) from paiements p where p.cagnotte_id = c.id and p.enveloppe = e.cle and p.sens = 'encaissement'),
      'sorti', coalesce((select sum(s.montant) from cagnotte_sorties s where s.cagnotte_id = c.id and s.enveloppe = e.cle and s.statut in ('validee','payee')), 0),
      'engage', coalesce((select sum(s.montant) from cagnotte_sorties s where s.cagnotte_id = c.id and s.enveloppe = e.cle and s.statut = 'a_valider'), 0)
    ) order by e.ordre) into env
  from (values ('courses', 1), ('obseques', 2), ('apres', 3)) as e(cle, ordre);
  return jsonb_build_object('id', c.id, 'slug', c.slug, 'titre', c.titre, 'texte', c.texte, 'statut', c.statut, 'public', c.public,
    'ouverte_le', c.ouverte_le, 'close_le', c.close_le, 'publication_id', c.publication_id,
    'referent', btrim(coalesce(ref.prenom, '') || ' ' || left(coalesce(ref.nom, ''), 1) || '.'),
    'referent_numero', case when gerer then ref.numero_membre end,
    'enveloppes', env, 'gerer', gerer);
end $$;

-- Don remis sur place (espèces, chèque, virement) : la trésorerie l'enregistre dans la bonne enveloppe
create or replace function encaisser_cagnotte(p_cagnotte uuid, p_enveloppe text, p_montant numeric, p_moyen moyen_paiement, p_donateur text)
returns text language plpgsql security definer set search_path = public as $$
declare c cagnottes; r paiements;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau.'; end if;
  select * into c from cagnottes where id = p_cagnotte;
  if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
  if c.statut <> 'ouverte' then raise exception 'Cette cagnotte est close.'; end if;
  if p_enveloppe not in ('courses','obseques','apres') then raise exception 'Choisissez une enveloppe.'; end if;
  r := _nouveau_paiement(null, coalesce(nullif(btrim(coalesce(p_donateur, '')), ''), 'Donateur'), 'cagnotte', p_montant, p_moyen,
         'Cagnotte : ' || c.titre, null, null, null, 'solidarite');
  update paiements set cagnotte_id = c.id, enveloppe = p_enveloppe where id = r.id;
  return r.numero_recu;
end $$;

-- Demander une sortie d'argent (paiement d'une facture ou virement au référent), dans la limite de l'enveloppe
create or replace function demander_sortie_cagnotte(p_cagnotte uuid, p_enveloppe text, p_montant numeric, p_mode text, p_beneficiaire text, p_motif text)
returns uuid language plpgsql security definer set search_path = public as $$
declare c cagnottes; dispo numeric; nouvel uuid; ref profils;
begin
  if not _peut_gerer_cagnottes() then raise exception 'Réservé au gouvernement, à la trésorerie et au pôle Solidarité.'; end if;
  select * into c from cagnottes where id = p_cagnotte for update;
  if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
  if p_enveloppe not in ('courses','obseques','apres') then raise exception 'Choisissez une enveloppe.'; end if;
  if p_mode not in ('facture','virement_referent') then raise exception 'Choisissez : payer une facture ou virer au référent.'; end if;
  if p_montant is null or p_montant <= 0 then raise exception 'Indiquez un montant.'; end if;
  select coalesce(sum(case when sens = 'remboursement' then -montant else montant end), 0) into dispo from paiements where cagnotte_id = c.id and enveloppe = p_enveloppe;
  dispo := dispo - coalesce((select sum(montant) from cagnotte_sorties where cagnotte_id = c.id and enveloppe = p_enveloppe and statut in ('a_valider','validee','payee')), 0);
  if p_montant > dispo then raise exception 'Il reste % € dans cette enveloppe : la sortie ne peut pas dépasser ce montant.', round(dispo, 2); end if;
  if p_mode = 'virement_referent' then select * into ref from profils where id = c.referent_id; end if;
  insert into cagnotte_sorties (cagnotte_id, enveloppe, montant, mode, beneficiaire, motif, demande_par)
  values (c.id, p_enveloppe, round(p_montant, 2), p_mode,
          case when p_mode = 'virement_referent' then btrim(coalesce(ref.prenom, '') || ' ' || coalesce(ref.nom, '')) || ' (référent)' else btrim(coalesce(p_beneficiaire, '')) end,
          nullif(btrim(coalesce(p_motif, '')), ''), auth.uid())
  returning id into nouvel;
  return nouvel;
end $$;

-- Valider ou refuser : le président et le trésorier, chacun une fois ; la sortie est validée quand les deux ont dit oui
create or replace function valider_sortie_cagnotte(p_sortie uuid, p_accord boolean, p_motif text default null)
returns text language plpgsql security definer set search_path = public as $$
declare s cagnotte_sorties; f text;
begin
  select fonction_bureau into f from profils where id = auth.uid();
  if f is distinct from 'president' and f is distinct from 'tresorier' then
    raise exception 'Seuls le président et le trésorier valident les sorties d’argent.';
  end if;
  select * into s from cagnotte_sorties where id = p_sortie for update;
  if s.id is null then raise exception 'Sortie introuvable.'; end if;
  if s.statut <> 'a_valider' then raise exception 'Cette sortie n’attend plus de validation.'; end if;
  if not p_accord then
    update cagnotte_sorties set statut = 'refusee', refus_motif = coalesce(nullif(btrim(coalesce(p_motif, '')), ''), 'Refusée')
     where id = s.id;
    return 'refusee';
  end if;
  if f = 'president' then
    if s.president_par is not null then raise exception 'Le président a déjà validé.'; end if;
    update cagnotte_sorties set president_par = auth.uid(), president_le = now() where id = s.id returning * into s;
  else
    if s.tresorier_par is not null then raise exception 'Le trésorier a déjà validé.'; end if;
    update cagnotte_sorties set tresorier_par = auth.uid(), tresorier_le = now() where id = s.id returning * into s;
  end if;
  if s.president_par is not null and s.tresorier_par is not null then
    update cagnotte_sorties set statut = 'validee' where id = s.id;
    return 'validee';
  end if;
  return 'en_attente_autre';
end $$;

-- La trésorerie note que l'argent est parti (facture payée ou virement fait)
create or replace function marquer_sortie_payee(p_sortie uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau.'; end if;
  update cagnotte_sorties set statut = 'payee', paye_le = now(), paye_par = auth.uid() where id = p_sortie and statut = 'validee';
  if not found then raise exception 'La sortie doit d’abord être validée par le président et le trésorier.'; end if;
end $$;

create or replace function cloturer_cagnotte(p_cagnotte uuid, p_ouvrir boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (est_gouvernement() or est_tresorerie()) then raise exception 'Réservé au gouvernement et à la trésorerie.'; end if;
  update cagnottes set statut = case when p_ouvrir then 'ouverte' else 'close' end, close_le = case when p_ouvrir then null else now() end where id = p_cagnotte;
end $$;

-- Don en ligne à une cagnotte (membre connecté, ou toute personne si la cagnotte est publique)
create or replace function ouvrir_don_cagnotte(p_slug text, p_enveloppe text, p_montant numeric, p_nom text, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cagnottes; moi profils; nouvel paiements_en_ligne; email text; nom text;
begin
  select * into c from cagnottes where slug = p_slug;
  if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
  if c.statut <> 'ouverte' then raise exception 'Cette cagnotte est close. Merci de votre générosité.'; end if;
  if not (c.public or a_signe_charte()) then raise exception 'Cette cagnotte est réservée aux membres : connectez-vous.'; end if;
  if p_enveloppe not in ('courses','obseques','apres') then raise exception 'Choisissez une enveloppe.'; end if;
  if p_montant is null or p_montant < 1 or p_montant > 5000 then raise exception 'Indiquez un don entre 1 € et 5 000 €.'; end if;
  if auth.uid() is not null then select * into moi from profils where id = auth.uid(); end if;
  nom := coalesce(nullif(btrim(coalesce(p_nom, '')), ''), btrim(coalesce(moi.prenom, '') || ' ' || coalesce(moi.nom, '')));
  if nom is null or char_length(nom) < 2 then raise exception 'Indiquez votre nom : la famille saura qui a donné.'; end if;
  if moi.id is not null then select u.email into email from auth.users u where u.id = moi.id; end if;
  email := coalesce(nullif(btrim(coalesce(p_email, '')), ''), email);
  insert into paiements_en_ligne (profil_id, objet, montant, cagnotte_id, enveloppe, donateur_nom, donateur_email)
  values (moi.id, 'cagnotte', round(p_montant, 2), c.id, p_enveloppe, left(nom, 120), left(email, 200)) returning * into nouvel;
  return jsonb_build_object('id', nouvel.id, 'montant', nouvel.montant, 'echeances', 1,
    'libelle', 'Cagnotte : ' || c.titre, 'prenom', coalesce(moi.prenom, nom), 'nom', moi.nom, 'email', email, 'slug', c.slug);
end $$;

-- Rattacher l'intention HelloAsso : aussi pour un don anonyme à une cagnotte (ouvert il y a moins de 30 minutes)
create or replace function attacher_checkout(p_id uuid, p_intent bigint, p_jeton text) returns void
language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  update paiements_en_ligne set checkout_intent_id = p_intent
   where id = p_id and statut = 'en_attente' and checkout_intent_id is null
     and (profil_id = auth.uid() or payeur_id = auth.uid()
          or (objet = 'cagnotte' and profil_id is null and created_at > now() - interval '30 minutes'));
  if not found then raise exception 'Paiement introuvable.'; end if;
end $$;

-- Confirmation : un don à une cagnotte est rangé dans sa cagnotte et son enveloppe
create or replace function confirmer_paiement_en_ligne(p_intent bigint, p_order bigint, p_montant_cents int, p_ref uuid, p_jeton text) returns text
language plpgsql security definer set search_path = public as $$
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
           fin_echeancier = (current_date + make_interval(months => l.echeances - 1))::date where id = l.id;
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

-- Liste des dons d'une cagnotte (gestion seulement) : qui a donné, combien, dans quelle enveloppe
create or replace function dons_cagnotte(p_cagnotte uuid) returns table (numero_recu text, donateur text, montant numeric, enveloppe text, moyen moyen_paiement, le timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not _peut_gerer_cagnottes() then raise exception 'Réservé au gouvernement, à la trésorerie et au pôle Solidarité.'; end if;
  return query select p.numero_recu, p.payeur_nom, p.montant, p.enveloppe, p.moyen, p.created_at
    from paiements p where p.cagnotte_id = p_cagnotte and p.sens = 'encaissement' order by p.created_at desc;
end $$;

revoke all on function _peut_gerer_cagnottes() from public, anon, authenticated;
revoke all on function creer_cagnotte(text, text, text, uuid, boolean), encaisser_cagnotte(uuid, text, numeric, moyen_paiement, text),
  demander_sortie_cagnotte(uuid, text, numeric, text, text, text), valider_sortie_cagnotte(uuid, boolean, text),
  marquer_sortie_payee(uuid), cloturer_cagnotte(uuid, boolean), dons_cagnotte(uuid) from public, anon;
grant execute on function creer_cagnotte(text, text, text, uuid, boolean), encaisser_cagnotte(uuid, text, numeric, moyen_paiement, text),
  demander_sortie_cagnotte(uuid, text, numeric, text, text, text), valider_sortie_cagnotte(uuid, boolean, text),
  marquer_sortie_payee(uuid), cloturer_cagnotte(uuid, boolean), dons_cagnotte(uuid) to authenticated;
revoke all on function cagnotte_etat(text), ouvrir_don_cagnotte(text, text, numeric, text, text) from public;
grant execute on function cagnotte_etat(text), ouvrir_don_cagnotte(text, text, numeric, text, text) to anon, authenticated;
