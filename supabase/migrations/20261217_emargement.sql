-- Émargement : présences par séance et par personne (inscrit, accompagnants, enfants), un billet QR par personne,
-- le parent qui inscrit ses enfants sans venir, l'accord « payé = non remboursé en cas d'absence »,
-- et les inscrits qui préviennent d'un retard ou d'une absence.

-- 1. Inscriptions : le parent participe-t-il ? accord non-remboursement
alter table inscriptions add column if not exists inscrit_participe boolean not null default true;
alter table inscriptions add column if not exists non_remboursable_accepte_le timestamptz;

-- 2. Chaque accompagnant a son billet (code) ; lien vers la fiche famille (enfant) ; âge
alter table inscription_personnes add column if not exists code text;
update inscription_personnes set code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)) where code is null;
alter table inscription_personnes alter column code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
alter table inscription_personnes alter column code set not null;
create unique index if not exists inscription_personnes_code_key on inscription_personnes(code);
alter table inscription_personnes add column if not exists personne_id uuid references personnes(id) on delete set null;
alter table inscription_personnes add column if not exists age int check (age is null or age between 0 and 120);

-- 3. Présences : une ligne par personne et par séance (personne null = l'inscrit lui-même)
create table if not exists presences (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references evenements(id) on delete cascade,
  seance timestamptz not null,
  inscription_id uuid not null references inscriptions(id) on delete cascade,
  personne_id uuid references inscription_personnes(id) on delete cascade,
  present boolean not null,
  par uuid references profils(id) on delete set null,
  le timestamptz not null default now()
);
create unique index if not exists presences_une_par_seance on presences (inscription_id, coalesce(personne_id, '00000000-0000-0000-0000-000000000000'::uuid), seance);
alter table presences enable row level security;
revoke all on presences from anon, authenticated;

-- 4. Les inscrits préviennent : retard ou absence
create table if not exists signalements (
  id uuid primary key default gen_random_uuid(),
  inscription_id uuid not null references inscriptions(id) on delete cascade,
  seance timestamptz,
  type text not null check (type in ('retard','absence')),
  message text check (char_length(message) <= 300),
  le timestamptz not null default now()
);
alter table signalements enable row level security;
revoke all on signalements from anon, authenticated;

-- Écrit les personnes d'une inscription (remplace la liste) ; garde le billet d'une personne déjà inscrite (même prénom + nom)
create or replace function _ecrire_personnes(p_inscription uuid, p_personnes jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0; anciens jsonb; ancien_code text; pid uuid;
begin
  select coalesce(jsonb_object_agg(lower(prenom || '|' || coalesce(nom, '')), code), '{}'::jsonb) into anciens
    from inscription_personnes where inscription_id = p_inscription;
  delete from inscription_personnes where inscription_id = p_inscription;
  if p_personnes is null or jsonb_typeof(p_personnes) <> 'array' then return 0; end if;
  if jsonb_array_length(p_personnes) > 19 then raise exception 'Vingt personnes au plus par inscription.'; end if;
  for x in select * from jsonb_array_elements(p_personnes) loop
    if nullif(btrim(coalesce(x->>'prenom', '')), '') is null then raise exception 'Indiquez le prénom de chaque personne inscrite.'; end if;
    pid := case when x->>'personne_id' ~ '^[0-9a-f-]{36}$' and gere_personne((x->>'personne_id')::uuid) then (x->>'personne_id')::uuid end;
    ancien_code := anciens->>lower(btrim(x->>'prenom') || '|' || coalesce(nullif(btrim(coalesce(x->>'nom', '')), ''), ''));
    insert into inscription_personnes (inscription_id, prenom, nom, telephone, lien_maison, personne_id, age, code)
    values (p_inscription, left(btrim(x->>'prenom'), 80), left(nullif(btrim(coalesce(x->>'nom', '')), ''), 80),
            left(nullif(btrim(coalesce(x->>'telephone', '')), ''), 30),
            case when x->>'lien' in ('dieme','ami','autre') then x->>'lien' end, pid,
            case when x->>'age' ~ '^\d{1,3}$' and (x->>'age')::int <= 120 then (x->>'age')::int end,
            coalesce(ancien_code, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Contrôles communs : au moins une personne qui vient ; accord de non-remboursement pour une activité payante
create or replace function _controle_inscription(ev evenements, p_participe boolean, n int, p_accord boolean) returns void
language plpgsql set search_path = public as $$
begin
  if not coalesce(p_participe, true) and n = 0 then raise exception 'Ajoutez au moins une personne : vous inscrivez quelqu’un sans venir vous-même.'; end if;
  if coalesce(ev.prix_carte, 0) > 0 and not coalesce(p_accord, false) then
    raise exception 'Cochez la case : en cas d’absence, le paiement n’est pas remboursé.';
  end if;
end $$;

drop function if exists inscrire_evenement_complet(text, text, text, text, text, boolean, jsonb);
create or replace function inscrire_evenement_complet(ev_slug text, p_nom text, p_tel text, p_email text, p_lien text, p_contact_ok boolean, p_personnes jsonb,
    p_participe boolean default true, p_accord_non_rembourse boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare v_code text; ins inscriptions; ev evenements; n int := coalesce(jsonb_array_length(case when jsonb_typeof(p_personnes) = 'array' then p_personnes end), 0);
begin
  select * into ev from evenements where slug = ev_slug;
  if ev.id is null then raise exception 'Événement introuvable'; end if;
  perform _controle_inscription(ev, p_participe, n, p_accord_non_rembourse);
  v_code := inscrire_evenement(ev_slug, p_nom, p_tel, p_email, greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n));
  select i.* into ins from inscriptions i where i.evenement_id = ev.id and i.code = v_code;
  if ins.id is null then return v_code; end if;
  update inscriptions set lien_maison = case when p_lien in ('dieme','ami','autre') then p_lien end,
         contact_ok = coalesce(p_contact_ok, false), inscrit_participe = coalesce(p_participe, true),
         non_remboursable_accepte_le = case when coalesce(p_accord_non_rembourse, false) then now() end
   where id = ins.id;
  if ins.profil_id is null or ins.profil_id = auth.uid() then perform _ecrire_personnes(ins.id, p_personnes); end if;
  return v_code;
end $$;

drop function if exists inscrire_activite_complet(uuid, jsonb, boolean, text, text);
create or replace function inscrire_activite_complet(p_evenement uuid, p_personnes jsonb, p_contact_ok boolean,
    p_urgence_nom text default null, p_urgence_tel text default null, p_participe boolean default true, p_accord_non_rembourse boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; ins inscriptions; ev evenements; n int := coalesce(jsonb_array_length(case when jsonb_typeof(p_personnes) = 'array' then p_personnes end), 0);
begin
  select * into ev from evenements where id = p_evenement;
  if ev.id is null then raise exception 'Activité introuvable.'; end if;
  perform _controle_inscription(ev, p_participe, n, p_accord_non_rembourse);
  r := inscrire_activite(p_evenement, greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n), p_urgence_nom, p_urgence_tel, null);
  select * into ins from inscriptions where evenement_id = p_evenement and profil_id = auth.uid() and annulee_le is null;
  if ins.id is not null then
    update inscriptions set contact_ok = coalesce(p_contact_ok, false), lien_maison = coalesce(lien_maison, 'dieme'),
           inscrit_participe = coalesce(p_participe, true),
           nb_personnes = greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n),
           non_remboursable_accepte_le = case when coalesce(p_accord_non_rembourse, false) then now() else non_remboursable_accepte_le end
     where id = ins.id;
    perform _ecrire_personnes(ins.id, p_personnes);
  end if;
  return r;
end $$;

-- Les billets d'une inscription (un par personne qui vient) : avec le code de l'inscription, ou pour son propre compte
create or replace function billets_inscription(p_slug text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ins inscriptions; ev evenements;
begin
  select * into ev from evenements where slug = p_slug;
  if ev.id is null then raise exception 'Activité introuvable.'; end if;
  select * into ins from inscriptions where evenement_id = ev.id and annulee_le is null
     and ((p_code is not null and code = upper(btrim(p_code))) or (p_code is null and auth.uid() is not null and profil_id = auth.uid()));
  if ins.id is null then raise exception 'Billet introuvable.'; end if;
  return jsonb_build_object('titre', ev.titre, 'debut', ev.debut, 'lieu', ev.lieu, 'code', ins.code, 'nom', ins.nom,
    'prix', ins.prix_applique, 'paye', ins.paye_le is not null, 'nb', ins.nb_personnes,
    'billets', (select coalesce(jsonb_agg(b order by b->>'ordre'), '[]'::jsonb) from (
        select jsonb_build_object('ordre', '0', 'nom', ins.nom, 'code', ins.code) b where ins.inscrit_participe
        union all
        select jsonb_build_object('ordre', '1' || to_char(p.created_at, 'YYYYMMDDHH24MISSUS'), 'nom', btrim(p.prenom || ' ' || coalesce(p.nom, '')), 'code', p.code)
          from inscription_personnes p where p.inscription_id = ins.id) t));
end $$;

-- La feuille d'émargement d'une séance : une ligne par personne, avec le responsable à joindre et ce qu'il a signalé
create or replace function feuille_emargement(p_evenement uuid, p_seance timestamptz)
returns table (inscription_id uuid, personne_id uuid, nom text, age int, responsable text, telephone text, enfant boolean,
               present boolean, signalement text, message text, paye boolean, prix numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not peut_gerer_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  return query
    with ins as (select * from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null),
    sig as (select distinct on (s.inscription_id) s.inscription_id, s.type, s.message from signalements s
             where s.inscription_id in (select id from ins) and (s.seance is null or s.seance = p_seance) order by s.inscription_id, s.le desc)
    select i.id, null::uuid, i.nom, null::int, null::text, i.telephone, false,
           (select pr.present from presences pr where pr.inscription_id = i.id and pr.personne_id is null and pr.seance = p_seance),
           sig.type, sig.message, i.paye_le is not null, i.prix_applique
      from ins i left join sig on sig.inscription_id = i.id where i.inscrit_participe
    union all
    select i.id, p.id, btrim(p.prenom || ' ' || coalesce(p.nom, '')), p.age,
           case when i.inscrit_participe then null else i.nom end, coalesce(p.telephone, i.telephone), coalesce(p.age < 18, not i.inscrit_participe),
           (select pr.present from presences pr where pr.inscription_id = i.id and pr.personne_id = p.id and pr.seance = p_seance),
           sig.type, sig.message, i.paye_le is not null, i.prix_applique
      from ins i join inscription_personnes p on p.inscription_id = i.id left join sig on sig.inscription_id = i.id
    order by 3;
end $$;

-- Cocher présent / absent (p_present null = effacer)
create or replace function marquer_presence(p_evenement uuid, p_seance timestamptz, p_inscription uuid, p_personne uuid, p_present boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not peut_gerer_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if not exists (select 1 from inscriptions where id = p_inscription and evenement_id = p_evenement) then raise exception 'Inscription introuvable.'; end if;
  if p_personne is not null and not exists (select 1 from inscription_personnes where id = p_personne and inscription_id = p_inscription) then
    raise exception 'Personne introuvable.'; end if;
  delete from presences where inscription_id = p_inscription and coalesce(personne_id, '00000000-0000-0000-0000-000000000000'::uuid)
    = coalesce(p_personne, '00000000-0000-0000-0000-000000000000'::uuid) and seance = p_seance;
  if p_present is not null then
    insert into presences (evenement_id, seance, inscription_id, personne_id, present, par)
    values (p_evenement, p_seance, p_inscription, p_personne, p_present, auth.uid());
  end if;
end $$;

-- Prévenir d'un retard ou d'une absence (avec le code du billet, ou depuis son compte)
create or replace function signaler_inscription(p_slug text, p_code text, p_type text, p_message text, p_seance timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare ins inscriptions; ev evenements;
begin
  if p_type not in ('retard','absence') then raise exception 'Choisissez : retard ou absence.'; end if;
  select * into ev from evenements where slug = p_slug;
  if ev.id is null then raise exception 'Activité introuvable.'; end if;
  select * into ins from inscriptions where evenement_id = ev.id and annulee_le is null
     and ((p_code is not null and code = upper(btrim(p_code))) or (p_code is null and auth.uid() is not null and profil_id = auth.uid()));
  if ins.id is null then raise exception 'Inscription introuvable.'; end if;
  if (select count(*) from signalements where inscription_id = ins.id and le > now() - interval '1 day') >= 10 then
    raise exception 'Trop de messages aujourd’hui : appelez directement l’organisateur.'; end if;
  insert into signalements (inscription_id, seance, type, message) values (ins.id, p_seance, p_type, left(nullif(btrim(coalesce(p_message, '')), ''), 300));
end $$;

-- Le scanner : reconnaît aussi le billet d'un accompagnant, et coche la présence de la séance du jour
create or replace function pointer(ev uuid, valeur text)
returns table (ok boolean, message text, nom text, deja boolean)
language plpgsql security definer set search_path = public as $$
declare r inscriptions; p profils; jeton text; acc inscription_personnes; e evenements; s timestamptz;
begin
  if not peut_pointer() then raise exception 'Réservé à l''équipe d''accueil'; end if;
  select * into e from evenements where id = ev;
  -- séance du jour (début ou séance dont la date est aujourd'hui, heure de Paris)
  select d into s from (select e.debut as d union select (jsonb_array_elements_text(coalesce(e.seances, '[]'::jsonb)))::timestamptz) t
   where (d at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date order by d limit 1;
  valeur := trim(valeur);
  if valeur ~* '/verif/[0-9a-f-]{36}' then
    jeton := substring(valeur from '([0-9a-fA-F-]{36})');
    select * into p from profils where carte_jeton::text = lower(jeton);
    if p.id is null then return query select false, 'Carte inconnue', null::text, false; return; end if;
    select * into r from inscriptions where evenement_id = ev and profil_id = p.id;
    if r.id is null then
      insert into inscriptions(evenement_id, profil_id, nom, telephone, email)
      values (ev, p.id, nom_affiche(p.id), p.telephone, p.email) returning * into r;
    elsif r.annulee_le is not null then
      update inscriptions set annulee_le = null where id = r.id returning * into r;
    end if;
  else
    valeur := upper(regexp_replace(valeur, '^.*[/=]', ''));
    select * into r from inscriptions where evenement_id = ev and code = valeur;
    if r.id is null then
      select a.* into acc from inscription_personnes a join inscriptions i on i.id = a.inscription_id where i.evenement_id = ev and a.code = valeur;
      if acc.id is null then return query select false, 'Code inconnu pour cet événement', null::text, false; return; end if;
      select * into r from inscriptions where id = acc.inscription_id;
      if r.annulee_le is not null then return query select false, 'Inscription annulée', acc.prenom, false; return; end if;
      if s is not null then
        if exists (select 1 from presences where inscription_id = r.id and personne_id = acc.id and seance = s and present) then
          return query select true, 'Déjà pointé', btrim(acc.prenom || ' ' || coalesce(acc.nom, '')), true; return; end if;
        perform marquer_presence(ev, s, r.id, acc.id, true);
      end if;
      return query select true, 'Bienvenue !', btrim(acc.prenom || ' ' || coalesce(acc.nom, '')) || ' (avec ' || r.nom || ')', false; return;
    end if;
    if r.annulee_le is not null then return query select false, 'Inscription annulée par la personne', r.nom, false; return; end if;
  end if;
  if s is not null and r.inscrit_participe then perform marquer_presence(ev, s, r.id, null, true); end if;
  if r.pointe_le is not null then
    return query select true, 'Déjà pointé à ' || to_char(r.pointe_le at time zone 'Europe/Paris','HH24:MI'), r.nom, true; return;
  end if;
  update inscriptions set pointe_le = now(), pointe_par = auth.uid() where id = r.id;
  return query select true, 'Bienvenue !', r.nom || case when r.nb_personnes > 1 then ' (+' || (r.nb_personnes-1) || ')' else '' end, false;
end $$;

-- Mes enfants (fiches famille que je gère, mineurs) pour les inscrire en un toucher
create or replace function mes_enfants() returns table (id uuid, prenom text, nom text, age int, classe text)
language sql stable security definer set search_path = public as $$
  select x.id, x.prenom, x.nom,
         case when x.date_naissance is not null then extract(year from age(x.date_naissance))::int
              when x.annee_naissance is not null then (extract(year from current_date)::int - x.annee_naissance) end,
         x.classe
    from personnes x
   where auth.uid() is not null and not coalesce(x.efface, false) and not coalesce(x.decede, false) and x.profil_id is distinct from auth.uid()
     and gere_personne(x.id)
     and (x.date_naissance > current_date - interval '18 years' or x.annee_naissance > extract(year from current_date)::int - 18
          or exists (select 1 from foyer_membres f where f.personne_id = x.id and f.role = 'enfant'))
   order by x.date_naissance desc nulls last, x.prenom;
$$;

revoke all on function _ecrire_personnes(uuid, jsonb), _controle_inscription(evenements, boolean, int, boolean) from public, anon, authenticated;
revoke all on function inscrire_evenement_complet(text, text, text, text, text, boolean, jsonb, boolean, boolean), billets_inscription(text, text),
  signaler_inscription(text, text, text, text, timestamptz) from public;
grant execute on function inscrire_evenement_complet(text, text, text, text, text, boolean, jsonb, boolean, boolean), billets_inscription(text, text),
  signaler_inscription(text, text, text, text, timestamptz) to anon, authenticated;
revoke all on function inscrire_activite_complet(uuid, jsonb, boolean, text, text, boolean, boolean), feuille_emargement(uuid, timestamptz),
  marquer_presence(uuid, timestamptz, uuid, uuid, boolean), mes_enfants() from public, anon;
grant execute on function inscrire_activite_complet(uuid, jsonb, boolean, text, text, boolean, boolean), feuille_emargement(uuid, timestamptz),
  marquer_presence(uuid, timestamptz, uuid, uuid, boolean), mes_enfants() to authenticated;
