-- Fonds d'avenir : la commission qui aide les membres à financer un projet (permis, études, logement, outil, entreprise…).
-- Décisions du président (19/12/2026) : aide mixte (une part donnée, une part prêtée à 0 %), aucun apport exigé,
-- impayé = rappels puis médiation familiale puis abandon (jamais de tribunal), déport pour lien proche
-- (même foyer, conjoint, parents, enfants, frères et sœurs).
-- Prêts toujours sans intérêt, sans frais, sans pénalité ; versement direct au prestataire, double validation.

create table if not exists dossiers_avenir (
  id uuid primary key default gen_random_uuid(),
  numero text unique,
  profil_id uuid not null references profils(id) on delete cascade,
  beneficiaire text,                       -- prénom de l'enfant concerné, si ce n'est pas le demandeur
  type text not null default 'autre' check (type in ('permis','etudes','logement','outil','entreprise','pret_bancaire','village','autre')),
  titre text not null default '',
  description text,
  cout_total numeric(10,2) not null default 0 check (cout_total >= 0),
  aides jsonb not null default '[]',      -- [{nom, statut: a_demander|demandee|obtenue|refusee, montant}]
  apport numeric(10,2) not null default 0 check (apport >= 0),
  prestataire text,                        -- auto-école, école, bailleur, fournisseur
  audition_mode text not null default 'famille' check (audition_mode in ('famille','huis_clos','visio')),
  famille_invitee text,
  consentement_le timestamptz,
  statut text not null default 'brouillon' check (statut in ('brouillon','depose','incomplet','instruction','audition','deliberation',
     'accorde','accorde_partiel','reporte','refuse','verse','en_remboursement','mediation','solde','clos','abandonne')),
  message_commission text,                 -- ce que voit le demandeur (pièces à ajouter, date d'audition…)
  audition_le timestamptz, audition_lieu text,
  montant_aide numeric(10,2) not null default 0 check (montant_aide >= 0),
  montant_pret numeric(10,2) not null default 0 check (montant_pret >= 0),
  differe_mois int not null default 0 check (differe_mois between 0 and 12),
  duree_mois int not null default 0 check (duree_mois between 0 and 48),
  motifs text, conditions text,
  decide_le timestamptz, decide_par uuid references profils(id),
  depose_le timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists votes_avenir (
  dossier_id uuid references dossiers_avenir(id) on delete cascade,
  votant uuid references profils(id) on delete cascade,
  deport boolean not null default false,
  notes jsonb not null default '{}',
  total int,
  avis text check (avis in ('accord','accord_partiel','reporte','refuse')),
  commentaire text,
  vote_le timestamptz not null default now(),
  primary key (dossier_id, votant)
);
create table if not exists versements_avenir (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references dossiers_avenir(id) on delete cascade,
  part text not null check (part in ('aide','pret')),
  montant numeric(10,2) not null check (montant > 0),
  prestataire text not null,
  reference text,
  prepare_par uuid not null references profils(id), prepare_le timestamptz not null default now(),
  valide_par uuid references profils(id), valide_le timestamptz,
  depense_id uuid references depenses(id)
);
create table if not exists remboursements_avenir (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references dossiers_avenir(id) on delete cascade,
  montant numeric(10,2) not null check (montant > 0),
  date_paiement date not null default current_date,
  moyen text,
  saisi_par uuid references profils(id), created_at timestamptz not null default now()
);
alter table dossiers_avenir enable row level security;
alter table votes_avenir enable row level security;
alter table versements_avenir enable row level security;
alter table remboursements_avenir enable row level security;
-- Aucun accès direct : tout passe par les fonctions ci-dessous.

insert into reglages (cle, valeur, libelle) values
  ('avenir_quorum', '3', 'Fonds d’avenir : nombre de votants nécessaires (hors déport)'),
  ('avenir_plafond_pct', '30', 'Fonds d’avenir : une aide ne dépasse pas ce % du fonds disponible')
on conflict (cle) do nothing;

create or replace function _est_commission() returns boolean language sql stable security definer set search_path = public as $$
  select est_gouvernement() or est_tresorerie() or dirige_le_pole('juridique');
$$;

-- Lien proche entre deux personnes : même personne, même foyer, conjoint, parent/enfant, frère/sœur.
create or replace function _lien_proche(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select a is not null and b is not null and (
    a = b
    or exists (select 1 from liens where type in ('conjoint','parent') and ((de_id = a and vers_id = b) or (de_id = b and vers_id = a)))
    or exists (select 1 from liens l1 join liens l2 on l2.de_id = l1.de_id and l2.type = 'parent'
                where l1.type = 'parent' and l1.vers_id = a and l2.vers_id = b)
    or exists (select 1 from foyer_membres x join foyer_membres y on y.foyer_id = x.foyer_id where x.personne_id = a and y.personne_id = b));
$$;
create or replace function _personne_de(p uuid) returns uuid language sql stable security definer set search_path = public as $$
  select id from personnes where profil_id = p and not efface order by created_at limit 1;
$$;

create or replace function _rembourse_avenir(d uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(montant), 0) from remboursements_avenir where dossier_id = d;
$$;
create or replace function _prete_avenir(d uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(montant), 0) from versements_avenir where dossier_id = d and part = 'pret' and valide_le is not null;
$$;

-- Tableau de la commission : argent disponible, argent prêté dehors, plafond d'une aide
create or replace function avenir_tableau() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f jsonb; prete numeric; rembourse numeric; dispo numeric; pct numeric;
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  f := etat_fonds('2000-01-01', current_date);
  select coalesce(sum(montant), 0) into prete from versements_avenir where part = 'pret' and valide_le is not null;
  select coalesce(sum(montant), 0) into rembourse from remboursements_avenir;
  pct := coalesce(nullif((select valeur from reglages where cle = 'avenir_plafond_pct'), '')::numeric, 30);
  dispo := round(coalesce((f->>'disponible')::numeric, 0) - prete + rembourse, 2);
  return jsonb_build_object('disponible_fonds', (f->>'disponible')::numeric, 'reserve_epreuves', (f->>'reserve')::numeric,
    'encours_prete', round(prete - rembourse, 2), 'disponible', dispo, 'plafond_pct', pct,
    'plafond', greatest(round(dispo * pct / 100, 2), 0),
    'quorum', coalesce(nullif((select valeur from reglages where cle = 'avenir_quorum'), '')::int, 3));
end $$;

/* ---------- Côté membre ---------- */
create or replace function mes_dossiers_avenir() returns setof jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(d) - 'decide_par' || jsonb_build_object('rembourse', _rembourse_avenir(d.id), 'prete', _prete_avenir(d.id),
      'verse_le', (select min(valide_le) from versements_avenir v where v.dossier_id = d.id and v.valide_le is not null))
    from dossiers_avenir d where d.profil_id = auth.uid() order by d.created_at desc;
$$;

create or replace function enregistrer_dossier_avenir(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p->>'id','')::uuid; d dossiers_avenir;
begin
  perform _exiger_membre_adulte();
  if v is not null then
    select * into d from dossiers_avenir where id = v and profil_id = auth.uid();
    if d.id is null then raise exception 'Dossier introuvable.'; end if;
    if d.statut not in ('brouillon','incomplet') then raise exception 'Ce dossier est déjà chez la commission : il ne se modifie plus.'; end if;
  end if;
  insert into dossiers_avenir as x (id, profil_id, beneficiaire, type, titre, description, cout_total, aides, apport, prestataire, audition_mode, famille_invitee)
  values (coalesce(v, gen_random_uuid()), auth.uid(), nullif(left(trim(coalesce(p->>'beneficiaire','')),60),''),
    coalesce(nullif(p->>'type',''),'autre'), left(trim(coalesce(p->>'titre','')),140), left(trim(coalesce(p->>'description','')),3000),
    greatest(coalesce(nullif(p->>'cout_total','')::numeric,0),0), coalesce(p->'aides','[]'::jsonb), greatest(coalesce(nullif(p->>'apport','')::numeric,0),0),
    nullif(left(trim(coalesce(p->>'prestataire','')),140),''), coalesce(nullif(p->>'audition_mode',''),'famille'), nullif(left(trim(coalesce(p->>'famille_invitee','')),300),''))
  on conflict (id) do update set beneficiaire = excluded.beneficiaire, type = excluded.type, titre = excluded.titre, description = excluded.description,
    cout_total = excluded.cout_total, aides = excluded.aides, apport = excluded.apport, prestataire = excluded.prestataire,
    audition_mode = excluded.audition_mode, famille_invitee = excluded.famille_invitee, updated_at = now()
  returning x.id into v;
  return v;
end $$;

create or replace function deposer_dossier_avenir(p_id uuid, p_consentement boolean) returns text language plpgsql security definer set search_path = public as $$
declare d dossiers_avenir; n int; num text;
begin
  select * into d from dossiers_avenir where id = p_id and profil_id = auth.uid() for update;
  if d.id is null then raise exception 'Dossier introuvable.'; end if;
  if d.statut not in ('brouillon','incomplet') then raise exception 'Ce dossier est déjà déposé.'; end if;
  if length(d.titre) < 3 or length(coalesce(d.description,'')) < 30 then raise exception 'Décrivez votre projet en quelques phrases avant de le déposer.'; end if;
  if d.cout_total <= 0 then raise exception 'Indiquez combien coûte le projet.'; end if;
  if not p_consentement then raise exception 'Merci d’accepter que la commission lise votre dossier.'; end if;
  if exists (select 1 from dossiers_avenir x where x.profil_id = auth.uid() and x.id <> d.id and x.statut in ('en_remboursement','mediation','verse')
             and x.montant_pret > _rembourse_avenir(x.id)) then
    raise exception 'Un prêt du fonds d’avenir est encore en cours de remboursement : la commission ne peut pas étudier un nouveau dossier pour l’instant (sauf urgence, parlez-en à la Solidarité).'; end if;
  num := d.numero;
  if num is null then
    select count(*) + 1 into n from dossiers_avenir where numero like 'AV-' || to_char(current_date,'YYYY') || '-%';
    num := 'AV-' || to_char(current_date,'YYYY') || '-' || lpad(n::text, 3, '0');
  end if;
  update dossiers_avenir set statut = 'depose', numero = num, depose_le = coalesce(depose_le, now()), consentement_le = now(), updated_at = now() where id = d.id;
  return num;
end $$;

create or replace function retirer_dossier_avenir(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update dossiers_avenir set statut = 'clos', message_commission = 'Retiré par le demandeur.', updated_at = now()
   where id = p_id and profil_id = auth.uid() and statut in ('brouillon','depose','incomplet','instruction','audition');
  if not found then raise exception 'Ce dossier ne peut plus être retiré.'; end if;
end $$;

/* ---------- Côté commission ---------- */
create or replace function dossiers_avenir_commission() returns setof jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(d) || jsonb_build_object('demandeur', nom_affiche(p.id), 'numero_membre', p.numero_membre,
           'votes', (select count(*) from votes_avenir v where v.dossier_id = d.id and not v.deport),
           'mon_vote', (select v.avis from votes_avenir v where v.dossier_id = d.id and v.votant = auth.uid()),
           'rembourse', _rembourse_avenir(d.id), 'prete', _prete_avenir(d.id))
    from dossiers_avenir d join profils p on p.id = d.profil_id
   where _est_commission() and d.statut <> 'brouillon'
   order by case when d.statut in ('depose','incomplet','instruction','audition','deliberation') then 0 else 1 end, d.depose_le desc nulls last;
$$;

create or replace function dossier_avenir_detail(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d dossiers_avenir; p profils;
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut = 'brouillon' then raise exception 'Dossier introuvable.'; end if;
  select * into p from profils where id = d.profil_id;
  return to_jsonb(d) || jsonb_build_object(
    'demandeur', nom_affiche(p.id), 'numero_membre', p.numero_membre, 'telephone', p.telephone, 'ville', p.ville,
    'lien_proche_moi', _lien_proche(_personne_de(auth.uid()), _personne_de(d.profil_id)),
    'votes', coalesce((select jsonb_agg(jsonb_build_object('votant', nom_affiche(q.id), 'moi', v.votant = auth.uid(), 'deport', v.deport,
               'notes', v.notes, 'total', v.total, 'avis', v.avis, 'commentaire', v.commentaire, 'vote_le', v.vote_le) order by v.vote_le)
               from votes_avenir v join profils q on q.id = v.votant where v.dossier_id = d.id), '[]'),
    'versements', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'part', v.part, 'montant', v.montant, 'prestataire', v.prestataire,
               'reference', v.reference, 'prepare_par', nom_affiche(a.id), 'prepare_moi', v.prepare_par = auth.uid(), 'valide_par', nom_affiche(b.id), 'valide_le', v.valide_le) order by v.prepare_le)
               from versements_avenir v join profils a on a.id = v.prepare_par left join profils b on b.id = v.valide_par where v.dossier_id = d.id), '[]'),
    'remboursements', coalesce((select jsonb_agg(jsonb_build_object('montant', r.montant, 'date', r.date_paiement, 'moyen', r.moyen) order by r.date_paiement)
               from remboursements_avenir r where r.dossier_id = d.id), '[]'),
    'rembourse', _rembourse_avenir(d.id), 'prete', _prete_avenir(d.id),
    'autres_dossiers', (select count(*) from dossiers_avenir x where x.profil_id = d.profil_id and x.id <> d.id and x.statut <> 'brouillon'),
    'tableau', avenir_tableau());
end $$;

create or replace function changer_statut_avenir(p_id uuid, p_statut text, p_message text default null,
  p_audition_le timestamptz default null, p_audition_lieu text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d dossiers_avenir;
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  if p_statut not in ('incomplet','instruction','audition','deliberation','reporte','mediation','en_remboursement','solde','clos','abandonne') then
    raise exception 'Étape inconnue.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut = 'brouillon' then raise exception 'Dossier introuvable.'; end if;
  if p_statut = 'abandonne' and not est_gouvernement() then raise exception 'L’abandon d’une créance est décidé par le bureau.'; end if;
  update dossiers_avenir set statut = p_statut,
    message_commission = coalesce(nullif(trim(coalesce(p_message,'')),''), message_commission),
    audition_le = coalesce(p_audition_le, audition_le), audition_lieu = coalesce(nullif(trim(coalesce(p_audition_lieu,'')),''), audition_lieu),
    updated_at = now() where id = p_id;
end $$;

-- Vote : 7 critères sur 100 ; déport automatique si lien proche
create or replace function voter_avenir(p_id uuid, p_deport boolean, p_notes jsonb, p_avis text, p_commentaire text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d dossiers_avenir; proche boolean; t int;
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut not in ('instruction','audition','deliberation','reporte') then raise exception 'Ce dossier n’est pas au vote.'; end if;
  if d.profil_id = auth.uid() then raise exception 'Vous ne pouvez pas voter sur votre propre dossier.'; end if;
  proche := _lien_proche(_personne_de(auth.uid()), _personne_de(d.profil_id));
  if proche or p_deport then
    insert into votes_avenir (dossier_id, votant, deport, notes, total, avis, commentaire)
    values (p_id, auth.uid(), true, '{}', null, null, case when proche then 'Lien proche avec le demandeur : déport.' else 'Déport déclaré.' end)
    on conflict (dossier_id, votant) do update set deport = true, notes = '{}', total = null, avis = null, commentaire = excluded.commentaire, vote_le = now();
    return;
  end if;
  if p_avis not in ('accord','accord_partiel','reporte','refuse') then raise exception 'Choisissez un avis.'; end if;
  select coalesce(sum(least(greatest(value::int, 0), case key when 'besoin' then 25 when 'utilite' then 20 when 'preparation' then 15
            when 'efforts' then 15 when 'remboursement' then 10 when 'engagement' then 10 when 'audition' then 5 else 0 end)), 0)::int
    into t from jsonb_each_text(coalesce(p_notes,'{}')) where value ~ '^\d+$';
  insert into votes_avenir (dossier_id, votant, deport, notes, total, avis, commentaire)
  values (p_id, auth.uid(), false, coalesce(p_notes,'{}'), t, p_avis, nullif(left(trim(coalesce(p_commentaire,'')),1000),''))
  on conflict (dossier_id, votant) do update set deport = false, notes = excluded.notes, total = excluded.total, avis = excluded.avis,
    commentaire = excluded.commentaire, vote_le = now();
  update dossiers_avenir set statut = 'deliberation', updated_at = now() where id = p_id and statut in ('instruction','audition');
end $$;

-- Décision écrite et motivée (quorum, plafond)
create or replace function decider_avenir(p_id uuid, p_decision text, p_aide numeric, p_pret numeric, p_motifs text,
  p_conditions text default null, p_differe int default 0, p_duree int default 0) returns void
language plpgsql security definer set search_path = public as $$
declare d dossiers_avenir; nv int; q int; tb jsonb;
begin
  if not (est_gouvernement() or est_tresorerie()) then raise exception 'La décision est signée par le président ou la trésorerie.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut not in ('instruction','audition','deliberation','reporte') then raise exception 'Ce dossier n’attend pas de décision.'; end if;
  if p_decision not in ('accorde','accorde_partiel','reporte','refuse') then raise exception 'Décision inconnue.'; end if;
  tb := avenir_tableau(); q := (tb->>'quorum')::int;
  select count(*) into nv from votes_avenir where dossier_id = p_id and not deport and avis is not null;
  if nv < q then raise exception 'Il faut % votes (hors déport) avant de décider : % pour l’instant.', q, nv; end if;
  if coalesce(trim(p_motifs),'') = '' then raise exception 'Écrivez les motifs de la décision (2 à 4 lignes).'; end if;
  if p_decision in ('accorde','accorde_partiel') then
    if coalesce(p_aide,0) + coalesce(p_pret,0) <= 0 then raise exception 'Indiquez le montant donné et/ou prêté.'; end if;
    if coalesce(p_aide,0) + coalesce(p_pret,0) > (tb->>'plafond')::numeric then
      raise exception 'Le montant dépasse le plafond : % € (% %% du fonds disponible).', tb->>'plafond', tb->>'plafond_pct'; end if;
    if coalesce(p_pret,0) > 0 and coalesce(p_duree,0) < 1 then raise exception 'Indiquez la durée de remboursement du prêt (en mois).'; end if;
  end if;
  update dossiers_avenir set statut = p_decision,
    montant_aide = case when p_decision in ('accorde','accorde_partiel') then coalesce(p_aide,0) else 0 end,
    montant_pret = case when p_decision in ('accorde','accorde_partiel') then coalesce(p_pret,0) else 0 end,
    differe_mois = coalesce(p_differe,0), duree_mois = coalesce(p_duree,0),
    motifs = left(trim(p_motifs),2000), conditions = nullif(left(trim(coalesce(p_conditions,'')),2000),''),
    decide_le = now(), decide_par = auth.uid(), updated_at = now() where id = p_id;
end $$;

-- Versement au prestataire : préparé par l'un, validé par un autre (président ou trésorerie)
create or replace function preparer_versement_avenir(p_id uuid, p_part text, p_montant numeric, p_prestataire text, p_reference text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare d dossiers_avenir; deja numeric; v uuid; plafond numeric;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut not in ('accorde','accorde_partiel','verse','en_remboursement') then raise exception 'Le dossier n’est pas accordé.'; end if;
  if p_part not in ('aide','pret') then raise exception 'Part inconnue.'; end if;
  if coalesce(trim(p_prestataire),'') = '' then raise exception 'Indiquez à qui l’argent est versé (auto-école, école, bailleur…). Jamais d’espèces à la personne.'; end if;
  select coalesce(sum(montant),0) into deja from versements_avenir where dossier_id = p_id and part = p_part;
  plafond := case p_part when 'aide' then d.montant_aide else d.montant_pret end;
  if deja + p_montant > plafond then
    raise exception 'Ce versement dépasse le montant accordé pour cette part.'; end if;
  insert into versements_avenir (dossier_id, part, montant, prestataire, reference, prepare_par)
  values (p_id, p_part, p_montant, trim(p_prestataire), nullif(trim(coalesce(p_reference,'')),''), auth.uid()) returning id into v;
  return v;
end $$;

create or replace function valider_versement_avenir(p_versement uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v versements_avenir; d dossiers_avenir; dep uuid;
begin
  if not (est_gouvernement() or est_tresorerie()) then raise exception 'Réservé au président et à la trésorerie.'; end if;
  select * into v from versements_avenir where id = p_versement for update;
  if v.id is null or v.valide_le is not null then raise exception 'Versement introuvable ou déjà validé.'; end if;
  if v.prepare_par = auth.uid() then raise exception 'Double validation : une autre personne que celle qui a préparé le versement doit le valider.'; end if;
  select * into d from dossiers_avenir where id = v.dossier_id;
  if v.part = 'aide' then
    insert into depenses (date_depense, montant, categorie, libelle, fournisseur, moyen, reference, saisi_par, valide_le, valide_par)
    values (current_date, v.montant, 'aides', 'Fonds d’avenir ' || coalesce(d.numero,'') || ' — part donnée', v.prestataire, 'virement', v.reference, v.prepare_par, now(), auth.uid())
    returning id into dep;
  end if;
  update versements_avenir set valide_par = auth.uid(), valide_le = now(), depense_id = dep where id = v.id;
  update dossiers_avenir set statut = case when d.montant_pret > 0 then 'en_remboursement' else 'verse' end, updated_at = now()
   where id = d.id and statut in ('accorde','accorde_partiel','verse');
end $$;

create or replace function rembourser_avenir(p_id uuid, p_montant numeric, p_date date default current_date, p_moyen text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d dossiers_avenir; reste numeric;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.montant_pret <= 0 then raise exception 'Ce dossier n’a pas de prêt.'; end if;
  reste := _prete_avenir(d.id) - _rembourse_avenir(d.id);
  if p_montant <= 0 or p_montant > reste then raise exception 'Le montant doit être compris entre 0 et le reste dû (% €).', reste; end if;
  insert into remboursements_avenir (dossier_id, montant, date_paiement, moyen, saisi_par) values (p_id, p_montant, coalesce(p_date, current_date), nullif(trim(coalesce(p_moyen,'')),''), auth.uid());
  if reste - p_montant <= 0 and _prete_avenir(d.id) >= d.montant_pret then
    update dossiers_avenir set statut = 'solde', updated_at = now() where id = p_id;
  elsif d.statut = 'mediation' then null;
  end if;
end $$;

revoke all on function _est_commission(), _lien_proche(uuid,uuid), _personne_de(uuid), _rembourse_avenir(uuid), _prete_avenir(uuid) from public, anon;
revoke all on function avenir_tableau(), mes_dossiers_avenir(), enregistrer_dossier_avenir(jsonb), deposer_dossier_avenir(uuid,boolean), retirer_dossier_avenir(uuid),
  dossiers_avenir_commission(), dossier_avenir_detail(uuid), changer_statut_avenir(uuid,text,text,timestamptz,text), voter_avenir(uuid,boolean,jsonb,text,text),
  decider_avenir(uuid,text,numeric,numeric,text,text,int,int), preparer_versement_avenir(uuid,text,numeric,text,text), valider_versement_avenir(uuid),
  rembourser_avenir(uuid,numeric,date,text) from public, anon;
grant execute on function avenir_tableau(), mes_dossiers_avenir(), enregistrer_dossier_avenir(jsonb), deposer_dossier_avenir(uuid,boolean), retirer_dossier_avenir(uuid),
  dossiers_avenir_commission(), dossier_avenir_detail(uuid), changer_statut_avenir(uuid,text,text,timestamptz,text), voter_avenir(uuid,boolean,jsonb,text,text),
  decider_avenir(uuid,text,numeric,numeric,text,text,int,int), preparer_versement_avenir(uuid,text,numeric,text,text), valider_versement_avenir(uuid),
  rembourser_avenir(uuid,numeric,date,text) to authenticated;
