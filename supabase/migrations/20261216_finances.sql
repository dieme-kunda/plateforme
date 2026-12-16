-- =====================================================================
--  Finances & comptabilité : traçabilité complète, dépôts, clôtures, dépenses,
--  remboursements (jamais d'effacement), export comptable, tableau de trésorerie, rapport d'AG.
-- =====================================================================

-- Qui tient les comptes : le bureau et le pôle Finances (hors jeune relève)
create or replace function est_tresorerie() returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement() or exists(select 1 from pole_membres where profil_id = auth.uid()
     and pole_id = 'finances' and fonction <> 'jeune_releve');
$$;

-- ---------- Plan comptable (modifiable par la trésorerie) ----------
create table if not exists plan_comptable (
  cle text primary key,
  compte text not null check (compte ~ '^[0-9]{3,8}$'),
  libelle text not null,
  journal text check (journal in ('CA','BQ','HA','OD'))
);
insert into plan_comptable (cle, compte, libelle, journal) values
  ('produit:carte','756000','Cotisations – cartes d''adhésion',null),
  ('produit:cotisation_mensuelle','756000','Cotisations mensuelles',null),
  ('produit:cotisation_senior','756000','Cotisations seniors',null),
  ('produit:evenement','706000','Participations aux activités',null),
  ('produit:service','706000','Participations aux services',null),
  ('produit:don','754100','Dons manuels',null),
  ('produit:cagnotte','754100','Dons – cagnottes',null),
  ('tresorerie:especes','530000','Caisse','CA'),
  ('tresorerie:cheque','511200','Chèques à encaisser','BQ'),
  ('tresorerie:virement','512000','Banque','BQ'),
  ('tresorerie:prelevement','512000','Banque','BQ'),
  ('tresorerie:carte_bancaire','512000','Banque','BQ'),
  ('tresorerie:helloasso','467100','HelloAsso – fonds à recevoir','HA'),
  ('tresorerie:banque','512000','Banque','BQ'),
  ('charge:achats','606000','Achats non stockés',null),
  ('charge:reception','625700','Réceptions',null),
  ('charge:transport','625100','Voyages et déplacements',null),
  ('charge:location','613200','Locations',null),
  ('charge:assurance','616000','Assurances',null),
  ('charge:communication','623000','Publicité, publications',null),
  ('charge:honoraires','622600','Honoraires',null),
  ('charge:intervenants','622800','Rémunérations d''intervenants',null),
  ('charge:frais_bancaires','627000','Frais bancaires',null),
  ('charge:aides','657000','Aides et secours versés',null),
  ('charge:autre','658000','Charges diverses',null)
on conflict (cle) do nothing;
alter table plan_comptable enable row level security;
drop policy if exists r_plan on plan_comptable; create policy r_plan on plan_comptable for select using (est_tresorerie());
drop policy if exists w_plan on plan_comptable; create policy w_plan on plan_comptable for update using (est_tresorerie()) with check (est_tresorerie());
grant select, update on plan_comptable to authenticated;

-- ---------- Paiements : liens, sens, référence ----------
do $$ begin
  if not exists (select 1 from pg_enum where enumtypid = 'moyen_paiement'::regtype and enumlabel = 'carte_bancaire') then
    alter type moyen_paiement add value 'carte_bancaire';
  end if;
end $$;
alter table paiements
  add column if not exists sens text not null default 'encaissement' check (sens in ('encaissement','remboursement')),
  add column if not exists origine_id uuid references paiements(id),
  add column if not exists evenement_id uuid references evenements(id) on delete set null,
  add column if not exists inscription_id uuid references inscriptions(id) on delete set null,
  add column if not exists pole_id text references poles(id) on delete set null,
  add column if not exists reference text check (char_length(reference) <= 80),
  add column if not exists depot_id uuid;

-- ---------- Dépôts en banque (bordereaux) ----------
create table if not exists depots (
  id uuid primary key default gen_random_uuid(),
  date_depot date not null default current_date,
  moyen text not null default 'especes' check (moyen in ('especes','cheque')),
  montant_attendu numeric(10,2) not null,
  montant_compte numeric(10,2) not null,
  ecart numeric(10,2) generated always as (montant_compte - montant_attendu) stored,
  reference text check (char_length(reference) <= 80),
  banque text check (char_length(banque) <= 60),
  note text check (char_length(note) <= 300),
  fait_par uuid references profils(id) on delete set null default auth.uid(),
  created_at timestamptz default now()
);
alter table depots enable row level security;
drop policy if exists r_depots on depots; create policy r_depots on depots for select using (est_tresorerie());
grant select on depots to authenticated;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'paiements_depot_fk') then
    alter table paiements add constraint paiements_depot_fk foreign key (depot_id) references depots(id);
  end if;
end $$;

-- ---------- Clôtures de caisse (fin de journée, par personne) ----------
create table if not exists clotures (
  id uuid primary key default gen_random_uuid(),
  jour date not null default current_date,
  personne_id uuid references profils(id) on delete set null,
  attendu numeric(10,2) not null,
  compte numeric(10,2) not null,
  ecart numeric(10,2) generated always as (compte - attendu) stored,
  note text check (char_length(note) <= 300),
  faite_par uuid references profils(id) on delete set null default auth.uid(),
  created_at timestamptz default now()
);
alter table clotures enable row level security;
drop policy if exists r_clotures on clotures; create policy r_clotures on clotures for select using (est_tresorerie() or personne_id = auth.uid());
grant select on clotures to authenticated;

-- ---------- Dépenses (proposées par les pôles, validées par la trésorerie) ----------
create table if not exists depenses (
  id uuid primary key default gen_random_uuid(),
  date_depense date not null default current_date,
  montant numeric(10,2) not null check (montant > 0),
  categorie text not null check (categorie in ('achats','reception','transport','location','assurance','communication',
                                               'honoraires','intervenants','frais_bancaires','aides','autre')),
  libelle text not null check (char_length(libelle) between 2 and 200),
  fournisseur text check (char_length(fournisseur) <= 120),
  pole_id text references poles(id) on delete set null,
  evenement_id uuid references evenements(id) on delete set null,
  moyen text not null default 'virement' check (moyen in ('especes','cheque','virement','prelevement','carte_bancaire')),
  reference text check (char_length(reference) <= 80),
  justificatif text check (char_length(justificatif) <= 300),
  saisi_par uuid references profils(id) on delete set null default auth.uid(),
  valide_le timestamptz, valide_par uuid references profils(id) on delete set null,
  annule_le timestamptz, motif_annulation text check (char_length(motif_annulation) <= 200),
  created_at timestamptz default now()
);
alter table depenses enable row level security;
drop policy if exists r_depenses on depenses;
create policy r_depenses on depenses for select using (est_tresorerie() or saisi_par = auth.uid() or dirige_le_pole(pole_id));
grant select on depenses to authenticated;

-- Pièces justificatives (privées)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('justificatifs', 'justificatifs', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;
drop policy if exists justif_lecture on storage.objects;
create policy justif_lecture on storage.objects for select to authenticated using (
  bucket_id = 'justificatifs' and (public.est_tresorerie() or owner = auth.uid()));
drop policy if exists justif_depot on storage.objects;
create policy justif_depot on storage.objects for insert to authenticated with check (
  bucket_id = 'justificatifs' and (public.est_tresorerie() or exists(select 1 from public.pole_membres m where m.profil_id = auth.uid() and m.fonction <> 'jeune_releve')));

-- ---------- Écriture d'un paiement (point unique, numéro de reçu) ----------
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
          case when p_moyen in ('especes','cheque') and p_sens = 'encaissement' then null else current_date end,
          p_sens, p_origine, p_evenement, p_inscription, p_pole, nullif(btrim(coalesce(p_reference,'')),''))
  returning * into r;
  return r;
end $$;

-- encaisser() garde sa signature ; ouvert à la trésorerie ; le pôle est déduit
create or replace function encaisser(p_profil uuid, p_objet objet_paiement, p_montant numeric,
                                     p_moyen moyen_paiement, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare r paiements; prof profils;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select * into prof from profils where id = p_profil;
  if p_profil is not null and prof.id is null then raise exception 'Membre introuvable'; end if;
  r := _nouveau_paiement(p_profil, case when p_profil is null then p_note end, p_objet, p_montant, p_moyen, p_note, null, null, null,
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

-- Paiement d'une inscription à une activité (organisateur ou trésorerie) : crée le reçu et coche « payé »
create or replace function encaisser_inscription(p_inscription uuid, p_moyen moyen_paiement, p_reference text default null,
                                                 p_montant numeric default null)
returns text language plpgsql security definer set search_path = public as $$
declare i inscriptions; ev evenements; r paiements; m numeric;
begin
  select * into i from inscriptions where id = p_inscription;
  if i.id is null then raise exception 'Inscription introuvable'; end if;
  if not (est_tresorerie() or peut_gerer_evenement(i.evenement_id)) then raise exception 'Réservé aux organisateurs et à la trésorerie'; end if;
  if i.paye_le is not null then raise exception 'Déjà payé (reçu %)', coalesce(i.paye_note, '?'); end if;
  select * into ev from evenements where id = i.evenement_id;
  m := coalesce(p_montant, coalesce(i.prix_applique, 0) * greatest(coalesce(i.nb_personnes, 1), 1));
  if m <= 0 then raise exception 'Activité gratuite : rien à encaisser.'; end if;
  r := _nouveau_paiement(i.profil_id, i.nom, 'evenement', m, p_moyen, ev.titre, p_reference, ev.id, i.id, ev.pole_id);
  perform set_config('dk.systeme', '1', true);
  update inscriptions set paye_le = now(), paye_note = r.numero_recu where id = i.id;
  perform set_config('dk.systeme', '0', true);
  return r.numero_recu;
end $$;

-- Remboursement / annulation : jamais d'effacement, une écriture inverse avec motif
create or replace function rembourser(p_paiement uuid, p_motif text, p_montant numeric default null, p_moyen moyen_paiement default null)
returns text language plpgsql security definer set search_path = public as $$
declare o paiements; r paiements; deja numeric;
begin
  select * into o from paiements where id = p_paiement;
  if o.id is null or o.sens <> 'encaissement' then raise exception 'Paiement introuvable'; end if;
  if not (est_tresorerie() or (o.evenement_id is not null and peut_gerer_evenement(o.evenement_id) and dirige_le_pole(o.pole_id))) then
    raise exception 'Réservé à la trésorerie';
  end if;
  if coalesce(btrim(p_motif), '') = '' then raise exception 'Le motif est obligatoire.'; end if;
  select coalesce(sum(montant), 0) into deja from paiements where origine_id = o.id and sens = 'remboursement';
  if coalesce(p_montant, o.montant - deja) <= 0 or coalesce(p_montant, o.montant - deja) > o.montant - deja then
    raise exception 'Montant de remboursement invalide (reste remboursable : % €).', o.montant - deja;
  end if;
  r := _nouveau_paiement(o.profil_id, o.payeur_nom, o.objet, coalesce(p_montant, o.montant - deja), coalesce(p_moyen, o.moyen),
                         p_motif, o.numero_recu, o.evenement_id, o.inscription_id, o.pole_id, 'remboursement', o.id);
  if o.inscription_id is not null and coalesce(p_montant, o.montant - deja) = o.montant - deja then
    perform set_config('dk.systeme', '1', true);
    update inscriptions set paye_le = null, paye_note = 'Remboursé ' || r.numero_recu where id = o.inscription_id;
    perform set_config('dk.systeme', '0', true);
  end if;
  return r.numero_recu;
end $$;

-- « Payé » ne se coche plus à la main : il passe par un reçu
create or replace function _inscriptions_paye() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('dk.systeme', true), '0') <> '1'
     and (new.paye_le is distinct from old.paye_le or new.paye_note is distinct from old.paye_note) then
    raise exception 'Le paiement s''enregistre avec « Encaisser » (un reçu est créé).';
  end if;
  return new;
end $$;
drop trigger if exists inscriptions_paye on inscriptions;
create trigger inscriptions_paye before update on inscriptions for each row execute function _inscriptions_paye();

-- ---------- Dépôts et clôtures ----------
create or replace function enregistrer_depot(p_ids uuid[], p_date date, p_montant_compte numeric,
                                             p_reference text default null, p_banque text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d uuid; att numeric; moy text; n int;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select coalesce(sum(montant), 0), min(moyen::text), count(distinct moyen) into att, moy, n
    from paiements where id = any(p_ids) and depose_en_banque_le is null and sens = 'encaissement' and moyen in ('especes','cheque');
  if att = 0 then raise exception 'Aucun paiement à déposer dans cette sélection.'; end if;
  if n > 1 then raise exception 'Déposez les espèces et les chèques séparément (un bordereau chacun).'; end if;
  insert into depots (date_depot, moyen, montant_attendu, montant_compte, reference, banque, note)
  values (coalesce(p_date, current_date), moy, att, coalesce(p_montant_compte, att), p_reference, p_banque, p_note)
  returning id into d;
  update paiements set depose_en_banque_le = coalesce(p_date, current_date), depot_id = d
   where id = any(p_ids) and depose_en_banque_le is null and sens = 'encaissement' and moyen in ('especes','cheque');
  return d;
end $$;

create or replace function marquer_depose(p_ids uuid[], p_date date default current_date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform enregistrer_depot(p_ids, p_date, null);
  select count(*) into n from paiements where id = any(p_ids) and depose_en_banque_le is not null;
  return n;
end $$;

create or replace function cloturer_caisse(p_compte numeric, p_jour date default current_date, p_personne uuid default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare qui uuid := coalesce(p_personne, auth.uid()); att numeric; c clotures;
begin
  if not (est_tresorerie() or qui = auth.uid()) then raise exception 'Réservé à la trésorerie'; end if;
  select coalesce(sum(case when sens = 'encaissement' then montant else -montant end), 0) into att
    from paiements where encaisse_par = qui and moyen = 'especes' and (created_at at time zone 'Europe/Paris')::date = p_jour;
  insert into clotures (jour, personne_id, attendu, compte, note) values (p_jour, qui, att, p_compte, p_note) returning * into c;
  return jsonb_build_object('attendu', c.attendu, 'compte', c.compte, 'ecart', c.ecart);
end $$;

-- ---------- Dépenses ----------
create or replace function ajouter_depense(p_date date, p_montant numeric, p_categorie text, p_libelle text, p_fournisseur text,
    p_pole text, p_moyen text, p_reference text default null, p_justificatif text default null, p_evenement uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d uuid;
begin
  if not (est_tresorerie() or peut_creer_pour_pole(p_pole)) then raise exception 'Réservé à la trésorerie et aux membres du pôle'; end if;
  insert into depenses (date_depense, montant, categorie, libelle, fournisseur, pole_id, moyen, reference, justificatif, evenement_id,
                        valide_le, valide_par)
  values (coalesce(p_date, current_date), p_montant, p_categorie, btrim(p_libelle), nullif(btrim(coalesce(p_fournisseur,'')),''), p_pole,
          coalesce(p_moyen,'virement'), nullif(btrim(coalesce(p_reference,'')),''), p_justificatif, p_evenement,
          case when est_tresorerie() then now() end, case when est_tresorerie() then auth.uid() end)
  returning id into d;
  return d;
end $$;

create or replace function valider_depense(p_depense uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie'; end if;
  update depenses set valide_le = now(), valide_par = auth.uid() where id = p_depense and valide_le is null and annule_le is null;
end $$;

create or replace function annuler_depense(p_depense uuid, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie'; end if;
  if coalesce(btrim(p_motif),'') = '' then raise exception 'Le motif est obligatoire.'; end if;
  update depenses set annule_le = now(), motif_annulation = btrim(p_motif) where id = p_depense and annule_le is null;
end $$;

-- ---------- Tableau de trésorerie ----------
create or replace function finances_tableau(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare res jsonb;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  with p as (select *, case when sens = 'encaissement' then montant else -montant end as net,
                    (created_at at time zone 'Europe/Paris')::date as jour from paiements),
       pp as (select * from p where jour between p_debut and p_fin),
       d as (select * from depenses where valide_le is not null and annule_le is null and date_depense between p_debut and p_fin)
  select jsonb_build_object(
    'periode', jsonb_build_object('debut', p_debut, 'fin', p_fin),
    'recettes', coalesce((select sum(montant) from pp where sens = 'encaissement'), 0),
    'remboursements', coalesce((select sum(montant) from pp where sens = 'remboursement'), 0),
    'recettes_nettes', coalesce((select sum(net) from pp), 0),
    'depenses', coalesce((select sum(montant) from d), 0),
    'resultat', coalesce((select sum(net) from pp), 0) - coalesce((select sum(montant) from d), 0),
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
        'especes', coalesce((select sum(montant) from p where moyen = 'especes' and sens = 'encaissement' and depose_en_banque_le is null), 0),
        'cheques', coalesce((select sum(montant) from p where moyen = 'cheque' and sens = 'encaissement' and depose_en_banque_le is null), 0),
        'plus_ancien', (select min(jour) from p where moyen in ('especes','cheque') and sens = 'encaissement' and depose_en_banque_le is null)),
    'depenses_a_valider', (select count(*) from depenses where valide_le is null and annule_le is null),
    'ecarts', jsonb_build_object(
        'depots', coalesce((select sum(ecart) from depots where date_depot between p_debut and p_fin), 0),
        'clotures', coalesce((select sum(ecart) from clotures where jour between p_debut and p_fin), 0)),
    'adhesion', jsonb_build_object(
        'cartes_actives', (select count(*) from profils where carte_valide(id)),
        'cotisants_a_jour', (select count(*) from profils where formule in ('cotisant','senior') and cotisation_a_jour_jusquau >= current_date),
        'cotisations_mensuelles_attendues', coalesce((select sum(case formule when 'senior' then 10 else 30 end) from profils
             where formule in ('cotisant','senior') and carte_valide(id)), 0))
  ) into res;
  return res;
end $$;

-- ---------- Export comptable (journal en partie double, format proche du FEC) ----------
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
                 t.compte tc, t.libelle tl, coalesce(t.journal, 'BQ') tj, pr.compte pcpt, pr.libelle pl
            from paiements x
            left join pc t on t.cle = 'tresorerie:' || x.moyen::text
            left join pc pr on pr.cle = 'produit:' || x.objet::text
           where (x.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin)
  -- encaissement : débit trésorerie / crédit produit ; remboursement : l'inverse
  select tj, jour, numero_recu, tc, tl, coalesce(note, objet::text) || ' – ' || coalesce(payeur_nom, ''),
         case when sens = 'encaissement' then montant else 0 end, case when sens = 'remboursement' then montant else 0 end,
         pole_id, payeur_nom from pay
  union all
  select tj, jour, numero_recu, pcpt, pl, coalesce(note, objet::text) || ' – ' || coalesce(payeur_nom, ''),
         case when sens = 'remboursement' then montant else 0 end, case when sens = 'encaissement' then montant else 0 end,
         pole_id, payeur_nom from pay
  union all
  -- dépôt en banque : débit banque / crédit caisse ou chèques à encaisser (montant compté ; l'écart en charge ou produit divers)
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         (select compte from pc where cle = 'tresorerie:banque'), 'Banque',
         'Dépôt ' || dp.moyen || coalesce(' – bordereau ' || dp.reference, ''), dp.montant_compte, 0::numeric, null::text, null::text
    from depots dp where dp.date_depot between p_debut and p_fin
  union all
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         (select compte from pc where cle = 'tresorerie:' || dp.moyen), (select libelle from pc where cle = 'tresorerie:' || dp.moyen),
         'Dépôt ' || dp.moyen, 0::numeric, dp.montant_attendu, null, null
    from depots dp where dp.date_depot between p_debut and p_fin
  union all
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         case when dp.ecart < 0 then '658000' else '758000' end, case when dp.ecart < 0 then 'Charges diverses (écart de caisse)' else 'Produits divers (écart de caisse)' end,
         'Écart de dépôt', case when dp.ecart < 0 then -dp.ecart else 0 end, case when dp.ecart > 0 then dp.ecart else 0 end, null, null
    from depots dp where dp.date_depot between p_debut and p_fin and dp.ecart <> 0
  union all
  -- dépenses validées : débit charge / crédit trésorerie
  select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), c.compte, c.libelle,
         de.libelle || coalesce(' – ' || de.fournisseur, ''), de.montant, 0::numeric, de.pole_id, de.fournisseur
    from depenses de left join pc c on c.cle = 'charge:' || de.categorie left join pc t on t.cle = 'tresorerie:' || de.moyen
   where de.valide_le is not null and de.annule_le is null and de.date_depense between p_debut and p_fin
  union all
  select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), t.compte, t.libelle,
         de.libelle || coalesce(' – ' || de.fournisseur, ''), 0::numeric, de.montant, de.pole_id, de.fournisseur
    from depenses de left join pc t on t.cle = 'tresorerie:' || de.moyen
   where de.valide_le is not null and de.annule_le is null and de.date_depense between p_debut and p_fin
  order by 2, 3, 7 desc;
end $$;

-- ---------- Rapport pour l'assemblée générale ----------
create or replace function rapport_ag(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_tresorerie() or est_gouvernement()) then raise exception 'Réservé au bureau'; end if;
  return finances_tableau(p_debut, p_fin) || jsonb_build_object(
    'equilibre', (select jsonb_build_object('debit', sum(debit), 'credit', sum(credit)) from export_comptable(p_debut, p_fin)),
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
        'nombre', (select count(*) from evenements where statut = 'publie' and debut::date between p_debut and p_fin),
        'participants', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.annulee_le is null and e.debut::date between p_debut and p_fin), 0),
        'presents', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.pointe_le is not null and e.debut::date between p_debut and p_fin), 0),
        'par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id,'bureau'), n) from (select pole_id, count(*) n from evenements
                          where statut = 'publie' and debut::date between p_debut and p_fin group by 1) z), '{}')),
    'demandes', coalesce((select jsonb_object_agg(coalesce(pole_id,'sans_pole'), jsonb_build_object('total', t, 'resolues', r)) from (
        select pole_id, count(*) t, count(*) filter (where statut in ('resolue','close')) r from demandes
         where created_at::date between p_debut and p_fin group by 1) z), '{}'));
end $$;

revoke all on function est_tresorerie(), _nouveau_paiement(uuid,text,objet_paiement,numeric,moyen_paiement,text,text,uuid,uuid,text,text,uuid),
  encaisser_inscription(uuid,moyen_paiement,text,numeric), rembourser(uuid,text,numeric,moyen_paiement),
  enregistrer_depot(uuid[],date,numeric,text,text,text), cloturer_caisse(numeric,date,uuid,text),
  ajouter_depense(date,numeric,text,text,text,text,text,text,text,uuid), valider_depense(uuid), annuler_depense(uuid,text),
  finances_tableau(date,date), export_comptable(date,date), rapport_ag(date,date) from public, anon;
revoke all on function _nouveau_paiement(uuid,text,objet_paiement,numeric,moyen_paiement,text,text,uuid,uuid,text,text,uuid) from authenticated;
grant execute on function est_tresorerie(), encaisser_inscription(uuid,moyen_paiement,text,numeric), rembourser(uuid,text,numeric,moyen_paiement),
  enregistrer_depot(uuid[],date,numeric,text,text,text), cloturer_caisse(numeric,date,uuid,text),
  ajouter_depense(date,numeric,text,text,text,text,text,text,text,uuid), valider_depense(uuid), annuler_depense(uuid,text),
  finances_tableau(date,date), export_comptable(date,date), rapport_ag(date,date) to authenticated;

-- La trésorerie lit tous les paiements
drop policy if exists r_paiements on paiements;
create policy r_paiements on paiements for select using (profil_id = auth.uid() or est_tresorerie());

-- Responsable/adjoint d'un pôle : lecture des reçus de son pôle (pour rembourser une activité)
drop policy if exists r_paiements_pole on paiements;
create policy r_paiements_pole on paiements for select using (pole_id is not null and dirige_le_pole(pole_id));
