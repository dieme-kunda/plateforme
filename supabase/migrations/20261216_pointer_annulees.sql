-- Pointage : un billet annulé ne fait pas entrer ; une carte réactive une inscription annulée
create or replace function pointer(ev uuid, valeur text)
returns table(ok boolean, message text, nom text, deja boolean)
language plpgsql security definer set search_path = public as $$
declare r inscriptions; p profils; jeton text;
begin
  if not peut_pointer() then raise exception 'Réservé à l''équipe d''accueil'; end if;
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
    if r.id is null then return query select false, 'Code inconnu pour cet événement', null::text, false; return; end if;
    if r.annulee_le is not null then return query select false, 'Inscription annulée par la personne', r.nom, false; return; end if;
  end if;
  if r.pointe_le is not null then
    return query select true, 'Déjà pointé à ' || to_char(r.pointe_le at time zone 'Europe/Paris','HH24:MI'), r.nom, true; return;
  end if;
  update inscriptions set pointe_le = now(), pointe_par = auth.uid() where id = r.id;
  return query select true, 'Bienvenue !', r.nom || case when r.nb_personnes > 1 then ' (+' || (r.nb_personnes-1) || ')' else '' end, false;
end $$;
