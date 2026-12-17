-- Documents de la maison : l'armoire où chaque pôle range ses affiches, dépliants, bulletins, questionnaires,
-- argumentaires, modèles et archives, pour les retrouver et les imprimer.

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  pole_id text references poles(id) on delete set null,          -- null = documents de toute la maison
  titre text not null check (length(trim(titre)) > 0),
  categorie text not null default 'autre'
    check (categorie in ('affiche','depliant','bulletin','questionnaire','argumentaire','fiche','modele','compte_rendu','charte','archive','autre')),
  description text,
  format text,                                                   -- ex. « A4 recto-verso », « 85 × 200 cm »
  chemin text not null,                                          -- chemin dans le bucket « documents »
  nom_fichier text not null,
  type_mime text,
  taille bigint,
  archive boolean not null default false,
  cree_par uuid references profils(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists documents_pole on documents (pole_id, archive, created_at desc);
alter table documents enable row level security;

-- Lire : le gouvernement voit tout ; un membre d'un pôle voit les documents de son pôle et ceux de toute la maison
create or replace function voit_document(p_pole text) returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement()
      or (p_pole is null and exists(select 1 from pole_membres where profil_id = auth.uid()))
      or (p_pole is not null and est_du_pole(p_pole));
$$;
-- Déposer, modifier, archiver : le gouvernement ; pour un pôle, ses membres hors jeunes de la relève
create or replace function gere_document(p_pole text) returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement() or (p_pole is not null and peut_creer_pour_pole(p_pole));
$$;
grant execute on function voit_document(text), gere_document(text) to authenticated;

drop policy if exists r_documents on documents;
create policy r_documents on documents for select using (voit_document(pole_id));
drop policy if exists w_documents on documents;
create policy w_documents on documents for all using (gere_document(pole_id)) with check (gere_document(pole_id));
grant select, insert, update, delete on documents to authenticated;

-- Les fichiers : bucket privé, rangés par dossier « maison/… » ou « <pôle>/… »
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 52428800,
        array['application/pdf','image/jpeg','image/png','image/webp','image/svg+xml',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

create or replace function _pole_du_chemin(p text) returns text
language sql immutable as $$ select nullif(split_part(p, '/', 1), 'maison'); $$;

drop policy if exists documents_lecture on storage.objects;
create policy documents_lecture on storage.objects for select to authenticated using (
  bucket_id = 'documents' and public.voit_document(public._pole_du_chemin(name)));
drop policy if exists documents_depot on storage.objects;
create policy documents_depot on storage.objects for insert to authenticated with check (
  bucket_id = 'documents' and public.gere_document(public._pole_du_chemin(name)));
drop policy if exists documents_suppression on storage.objects;
create policy documents_suppression on storage.objects for delete to authenticated using (
  bucket_id = 'documents' and public.gere_document(public._pole_du_chemin(name)));
