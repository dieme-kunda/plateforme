-- Accueil : l'équipe qui scanne voit le nom des inscrits, jamais leur téléphone
create or replace function liste_accueil(p_evenement uuid)
returns table(id uuid, code text, nom text, nb_personnes int, profil_id uuid, pointe_le timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (peut_pointer() or peut_gerer_evenement(p_evenement)) then raise exception 'Réservé à l''équipe d''accueil'; end if;
  return query select i.id, i.code, i.nom, i.nb_personnes, i.profil_id, i.pointe_le
    from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null order by i.nom;
end $$;

-- Inscription sur place par l'équipe d'accueil (capacité vérifiée en base)
create or replace function inscrire_sur_place(p_evenement uuid, p_nom text, p_tel text default null, p_nb int default 1)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare ev evenements; total int; r inscriptions;
begin
  if not (peut_pointer() or peut_gerer_evenement(p_evenement)) then raise exception 'Réservé à l''équipe d''accueil'; end if;
  if coalesce(btrim(p_nom), '') = '' then raise exception 'Le nom est obligatoire.'; end if;
  select * into ev from evenements where id = p_evenement;
  if ev.id is null then raise exception 'Événement introuvable.'; end if;
  select coalesce(sum(nb_personnes), 0) into total from inscriptions where evenement_id = ev.id and annulee_le is null;
  if ev.capacite is not null and total + greatest(coalesce(p_nb, 1), 1) > ev.capacite then
    raise exception 'Complet : % place(s) restante(s).', greatest(ev.capacite - total, 0);
  end if;
  insert into inscriptions(evenement_id, nom, telephone, nb_personnes, prix_applique)
  values (ev.id, btrim(p_nom), nullif(btrim(coalesce(p_tel, '')), ''), greatest(coalesce(p_nb, 1), 1), coalesce(ev.prix_carte, 0))
  returning * into r;
  return r.code;
end $$;

drop policy if exists r_inscriptions on inscriptions;
create policy r_inscriptions on inscriptions for select using (profil_id = auth.uid() or peut_gerer_evenement(evenement_id) or est_gouvernement());

revoke all on function liste_accueil(uuid), inscrire_sur_place(uuid, text, text, int) from public, anon;
grant execute on function liste_accueil(uuid), inscrire_sur_place(uuid, text, text, int) to authenticated;
