-- =====================================================================================================================
--  DIÉMÉ KUNDA : ux_rapide_corr.sql (30/12/2026) — complément de ux_rapide.sql (edba8c17), sans le réécrire.
--  Défaut corrigé (REVERIF-FROMAGER-UX §5, point 6) : ux_rapide.retour_arriere.sql supprime la colonne evenements.reservee_concernes ;
--  à la réapplication, ux_rapide.sql remet « true » sur toute réunion non publique qui n'est pas une AG. Une réunion choisie
--  « Tous les membres » (reservee_concernes = false) devenait donc « Réservée » sans que personne le sache.
--  Principe : une mémoire du choix, hors de la colonne, qui survit au retour arrière de ux_rapide :
--   - table _ux_rapide_memoire (evenement_id → reservee), tenue à jour par un déclencheur AFTER INSERT OR UPDATE sur evenements
--     (sans liste de colonnes : il ne bloque pas la suppression de la colonne, et ne fait rien quand elle n'existe pas) ;
--   - déclencheur BEFORE UPDATE qui, SEULEMENT pendant la (ré)application de ux_rapide.sql (sa table _ux_rapide_sauvegarde vient
--     d'être créée dans la même transaction), remet la valeur mémorisée (avec la même normalisation : jamais réservée pour une AG,
--     une réunion d'information générale, une activité publique ou autre qu'une réunion).
--  Première application de ux_rapide (mémoire vide) : inchangée. Réunions créées pendant que ux_rapide était défait : règle de
--  ux_rapide (pas de choix connu). À appliquer après ux_rapide.sql (ou avant : il attend alors la colonne). Indépendant de
--  communication.sql. Rejouable, gardé (md5). Retour : ux_rapide_corr.retour_arriere.sql. Tests : ux_rapide_corr_tests.sh.
--  ORDRE des retours : voir ORDRE-RETOURS.md (ce complément RESTE en place quand on défait puis réapplique ux_rapide : c'est son but).
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';

do $garde$
declare r record;
begin
  for r in select * from (values
      ('public._ux_reservee_memoriser()', 'd2781732437f86289a30c132579c03ee'),
      ('public._ux_reservee_restaurer()', '3c6f0262b58d9042a2e2b8b30a32506a')) v(sig, attendu) loop
    if to_regprocedure(r.sig) is not null and md5(pg_get_functiondef(r.sig::regprocedure)) <> r.attendu then
      raise exception 'ux_rapide_corr : % existe dans une autre version. Rien n''est appliqué.', r.sig;
    end if;
  end loop;
end $garde$;

create table if not exists public._ux_rapide_memoire (
  evenement_id uuid primary key references public.evenements(id) on delete cascade,
  reservee boolean not null,
  le timestamptz not null default now());
alter table public._ux_rapide_memoire enable row level security;   -- aucune politique : seulement par les déclencheurs
revoke all on public._ux_rapide_memoire from public, anon, authenticated;
comment on table public._ux_rapide_memoire is 'ux_rapide_corr : dernier choix « Pour qui » (reservee_concernes) de chaque réunion, gardé quand ux_rapide est défait, remis à sa réapplication.';

CREATE OR REPLACE FUNCTION public._ux_reservee_memoriser()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v jsonb := to_jsonb(new) -> 'reservee_concernes';
begin
  if v is null or jsonb_typeof(v) <> 'boolean' then return null; end if;     -- colonne absente (ux_rapide défait) : rien
  insert into _ux_rapide_memoire (evenement_id, reservee) values (new.id, (v #>> '{}')::boolean)
  on conflict (evenement_id) do update set reservee = excluded.reservee, le = now()
   where _ux_rapide_memoire.reservee is distinct from excluded.reservee;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public._ux_reservee_restaurer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare m boolean;
begin
  -- seulement pendant la (ré)application de ux_rapide.sql : sa table de sauvegarde vient d'être créée dans CETTE transaction
  if not (to_jsonb(new) ? 'reservee_concernes') or to_regclass('public._ux_rapide_sauvegarde') is null then return new; end if;
  if not exists (select 1 from public._ux_rapide_sauvegarde where sauve_le = now()) then return new; end if;
  select reservee into m from _ux_rapide_memoire where evenement_id = new.id;
  if not found then return new; end if;
  if m and (new.type is distinct from 'reunion' or coalesce(new.public, false) or coalesce(public._reunion_generale(new.titre), false)) then
    m := false;                                                               -- même normalisation que ux_rapide
  end if;
  return jsonb_populate_record(new, jsonb_build_object('reservee_concernes', m));
end $function$;

revoke all on function public._ux_reservee_memoriser(), public._ux_reservee_restaurer() from public, anon, authenticated;

drop trigger if exists zz_ux_reservee_restaurer on public.evenements;
create trigger zz_ux_reservee_restaurer before update on public.evenements
  for each row execute function public._ux_reservee_restaurer();
drop trigger if exists zz_ux_reservee_memoire on public.evenements;
create trigger zz_ux_reservee_memoire after insert or update on public.evenements
  for each row execute function public._ux_reservee_memoriser();

-- état de départ de la mémoire : les choix actuels (si ux_rapide est en place)
do $r$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'evenements' and column_name = 'reservee_concernes') then
    execute $q$insert into public._ux_rapide_memoire (evenement_id, reservee) select id, reservee_concernes from public.evenements
               on conflict (evenement_id) do update set reservee = excluded.reservee, le = now()
                where public._ux_rapide_memoire.reservee is distinct from excluded.reservee$q$;
  end if;
  raise notice 'ux_rapide_corr : en place (% choix mémorisés).', (select count(*) from public._ux_rapide_memoire);
end $r$;

do $fin$
begin
  if md5(pg_get_functiondef('public._ux_reservee_memoriser()'::regprocedure)) <> 'd2781732437f86289a30c132579c03ee'
     or md5(pg_get_functiondef('public._ux_reservee_restaurer()'::regprocedure)) <> '3c6f0262b58d9042a2e2b8b30a32506a' then
    raise exception 'ux_rapide_corr : fonctions écrites dans une version inattendue : annulé.';
  end if;
end $fin$;

commit;
