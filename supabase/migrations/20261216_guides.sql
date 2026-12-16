-- Guides d'accompagnement : pour chaque motif de demande (CAF, loyer, banque…),
-- quelques questions posées à la famille (réponses jointes à la demande)
-- et une fiche pour l'équipe (conseils, documents, où orienter, script d'appel, réponses types).
alter table demandes add column if not exists motif text check (char_length(motif) <= 80),
                     add column if not exists reponses jsonb not null default '{}'::jsonb;

create table if not exists guides (
  cle text primary key,                         -- ex. demarches:caf
  service_id text not null references services(id) on delete cascade,
  motif text not null check (char_length(motif) <= 80),
  intro text check (char_length(intro) <= 600),   -- phrase affichée à la famille
  questions jsonb not null default '[]'::jsonb,  -- [{id, label, type: choix|multi|oui_non|texte|nombre, options:[...], aide}]
  ordre int default 0,
  actif boolean not null default true,
  unique (service_id, motif)
);
alter table guides enable row level security;
drop policy if exists r_guides on guides; create policy r_guides on guides for select using (auth.uid() is not null);
drop policy if exists w_guides on guides; create policy w_guides on guides for all
  using (est_gouvernement() or dirige_le_pole((select pole_id from services s where s.id = service_id)))
  with check (est_gouvernement() or dirige_le_pole((select pole_id from services s where s.id = service_id)));
grant select, insert, update, delete on guides to authenticated;

create table if not exists guides_equipe (
  cle text primary key references guides(cle) on delete cascade,
  a_savoir text check (char_length(a_savoir) <= 6000),        -- l'essentiel à comprendre (markdown simple)
  questions_a_poser jsonb not null default '[]'::jsonb,       -- à l'appel : liste de questions
  documents jsonb not null default '[]'::jsonb,               -- pièces à réunir
  orientations jsonb not null default '[]'::jsonb,            -- [{nom, quand, url, tel}]
  reponses_types jsonb not null default '[]'::jsonb,          -- [{titre, texte}] messages prêts à envoyer
  vigilance text check (char_length(vigilance) <= 2000),      -- limites, quand passer la main (avocate, assistante sociale…)
  sources jsonb not null default '[]'::jsonb,                 -- [{titre, url, consulte_le}]
  mis_a_jour_le date default current_date,
  mis_a_jour_par uuid references profils(id) on delete set null,
  verifie_par text check (char_length(verifie_par) <= 120)
);
alter table guides_equipe enable row level security;
create or replace function _pole_du_guide(c text) returns text
language sql stable security definer set search_path = public as $$
  select s.pole_id from guides g join services s on s.id = g.service_id where g.cle = c
$$;
drop policy if exists r_guides_equipe on guides_equipe; create policy r_guides_equipe on guides_equipe for select
  using (est_gouvernement() or est_du_pole(_pole_du_guide(cle)) or exists(select 1 from pole_membres where profil_id = auth.uid()));
drop policy if exists w_guides_equipe on guides_equipe; create policy w_guides_equipe on guides_equipe for all
  using (est_gouvernement() or dirige_le_pole(_pole_du_guide(cle)))
  with check (est_gouvernement() or dirige_le_pole(_pole_du_guide(cle)));
grant select, insert, update, delete on guides_equipe to authenticated;
revoke all on function _pole_du_guide(text) from public, anon;
grant execute on function _pole_du_guide(text) to authenticated;
