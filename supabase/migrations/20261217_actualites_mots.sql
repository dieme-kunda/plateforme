-- Fil d'actualité (image et « à la une ») et mots en joola gérés par le pôle Culture & Patrimoine.

alter table publications add column if not exists image_url text;
alter table publications add column if not exists a_la_une boolean not null default false;
alter table evenements add column if not exists a_la_une boolean not null default false;
-- evenements est lu colonne par colonne (infos réservées aux inscrits) : ouvrir la nouvelle colonne
grant select (a_la_une) on evenements to anon, authenticated;

-- Mots en joola : le pôle Culture & Patrimoine les écrit et les publie ; tout le monde lit ce qui est publié
create table if not exists mots_joola (
  id uuid primary key default gen_random_uuid(),
  mot text not null check (length(trim(mot)) > 0),
  sens text,                 -- traduction en français
  usage text,                -- quand on le dit, exemple de phrase
  reponse text,              -- la réponse attendue (pour une salutation)
  categorie text not null default 'salutations'
    check (categorie in ('salutations','famille','politesse','fetes','vie_quotidienne','proverbes')),
  publie boolean not null default false check (not publie or length(trim(coalesce(sens, ''))) > 0),
  ordre int not null default 100,
  cree_par uuid references profils(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table mots_joola enable row level security;

create or replace function gere_mots_joola() returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement() or peut_creer_pour_pole('culture');
$$;
grant execute on function gere_mots_joola() to anon, authenticated;

drop policy if exists r_mots on mots_joola;
create policy r_mots on mots_joola for select using (publie or gere_mots_joola());
drop policy if exists w_mots on mots_joola;
create policy w_mots on mots_joola for all using (gere_mots_joola()) with check (gere_mots_joola());
grant select on mots_joola to anon, authenticated;
grant insert, update, delete on mots_joola to authenticated;

-- Premiers mots, en brouillon : le pôle Culture complète le sens et publie
insert into mots_joola (mot, categorie, ordre, publie, cree_par)
select v.mot, 'salutations', v.o, false, null
from (values ('Kasumay', 1), ('Di safoul', 2)) as v(mot, o)
where not exists (select 1 from mots_joola);
