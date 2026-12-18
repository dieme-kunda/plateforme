-- Mots joola : propositions des membres et entrées sourcées à vérifier, validées par le pôle Culture.
-- Rien n'est publié sans validation (publie = false tant que la Culture n'a pas vérifié).
alter table mots_joola
  add column if not exists statut text not null default 'valide' check (statut in ('propose','a_verifier','valide','refuse')),
  add column if not exists variante text,
  add column if not exists source text,
  add column if not exists propose_par uuid references profils(id) on delete set null,
  add column if not exists note_culture text;

-- Un membre propose un mot (ou une correction) : il arrive en attente chez le pôle Culture.
create or replace function proposer_mot_joola(p_mot text, p_sens text, p_usage text default null, p_reponse text default null,
  p_categorie text default 'vie_quotidienne', p_variante text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null or not exists (select 1 from profils where id = auth.uid()) then raise exception 'Connectez-vous pour proposer un mot.'; end if;
  if coalesce(trim(p_mot),'') = '' or coalesce(trim(p_sens),'') = '' then raise exception 'Indiquez le mot et son sens.'; end if;
  if (select count(*) from mots_joola where propose_par = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Merci ! Vous avez déjà proposé beaucoup de mots aujourd’hui : la Culture les regarde d’abord.'; end if;
  insert into mots_joola (mot, sens, usage, reponse, categorie, variante, publie, statut, propose_par, cree_par, ordre)
  values (left(trim(p_mot),80), left(trim(p_sens),200), nullif(left(trim(coalesce(p_usage,'')),300),''), nullif(left(trim(coalesce(p_reponse,'')),80),''),
    case when p_categorie in ('salutations','politesse','famille','fetes','vie_quotidienne','proverbes') then p_categorie else 'vie_quotidienne' end,
    nullif(left(trim(coalesce(p_variante,'')),40),''), false, 'propose', auth.uid(), auth.uid(), 100)
  returning id into v;
  return v;
end $$;
revoke all on function proposer_mot_joola(text,text,text,text,text,text) from public, anon;
grant execute on function proposer_mot_joola(text,text,text,text,text,text) to authenticated;

-- Mes propositions (pour que le membre voie où elles en sont)
create or replace function mes_mots_proposes()
returns table (id uuid, mot text, sens text, statut text, publie boolean, note_culture text, created_at timestamptz)
language sql security definer stable set search_path = public as $$
  select id, mot, sens, statut, publie, note_culture, created_at from mots_joola where propose_par = auth.uid() order by created_at desc limit 50;
$$;
revoke all on function mes_mots_proposes() from public, anon;
grant execute on function mes_mots_proposes() to authenticated;

-- Publier un mot vaut validation
create or replace function _mot_statut() returns trigger language plpgsql as $$
begin
  if new.publie and new.statut <> 'valide' then new.statut := 'valide'; end if;
  return new;
end $$;
drop trigger if exists mot_statut on mots_joola;
create trigger mot_statut before insert or update on mots_joola for each row execute function _mot_statut();
