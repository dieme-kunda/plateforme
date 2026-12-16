-- Famille V3 : nom de jeune fille / d'épouse, deux villages, situation de chaque proche,
-- enfants par alliance (lien gardé, jamais affiché), côté mère (« Assempoul »), mes oncles,
-- fiche déjà remplie quand un proche s'inscrit.

-- 1. Champs des personnes de l'arbre
alter table personnes
  add column if not exists nom_usage text check (char_length(nom_usage) <= 80),
  add column if not exists telephone text check (char_length(telephone) <= 30),
  add column if not exists email text check (char_length(email) <= 120),
  add column if not exists ville text check (char_length(ville) <= 80),
  add column if not exists activite text check (activite in ('en_activite','retraite','etudiant','scolarise','recherche_emploi','au_foyer','autre')),
  add column if not exists metier text check (char_length(metier) <= 120),
  add column if not exists logement text check (logement in ('proprietaire','locataire','heberge','autre')),
  add column if not exists classe text check (char_length(classe) <= 60),
  add column if not exists etablissement text check (char_length(etablissement) <= 120),
  add column if not exists besoins_codes text[] not null default '{}',
  add column if not exists village2_id int references villages(id) on delete set null,
  add column if not exists village2_type text check (village2_type in ('maternel','origine','alliance','autre')),
  add column if not exists notes text check (char_length(notes) <= 500);

-- 2. Champs du profil (le membre lui-même)
alter table profils
  add column if not exists nom_usage text check (char_length(nom_usage) <= 80),
  add column if not exists activite text check (activite in ('en_activite','retraite','etudiant','scolarise','recherche_emploi','au_foyer','autre')),
  add column if not exists logement text check (logement in ('proprietaire','locataire','heberge','autre')),
  add column if not exists village2 text check (char_length(village2) <= 80),
  add column if not exists village2_id int references villages(id) on delete set null,
  add column if not exists village2_type text check (village2_type in ('maternel','origine','alliance','autre')),
  add column if not exists afficher_cote_mere boolean not null default true;

-- 3. Enfant du conjoint : lien « alliance » (sert à la cohérence, jamais montré)
alter table liens drop constraint if exists liens_qualite_chk;
alter table liens add constraint liens_qualite_chk check (
     (type = 'parent'   and (qualite is null or qualite in ('naissance','adoption','tutelle','confie','alliance')))
  or (type = 'conjoint' and (qualite is null or qualite in ('mariage','union','separes','divorces'))));

-- 4. Écriture d'une fiche (nouveaux champs autorisés)
create or replace function _ecrire_personne(p uuid, d jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare inconnus text;
begin
  d := coalesce(d, '{}'::jsonb);
  select string_agg(k, ', ') into inconnus from jsonb_object_keys(d) k
   where k not in ('prenom','nom','sexe','date_naissance','annee_naissance','lieu_naissance','pays_naissance',
                   'village_id','pays_residence','annee_arrivee_france','decede','date_deces','annee_deces',
                   'origine','origine_precision','consentement_origine','visibilite','consentement_personne','au_foyer',
                   'nom_usage','telephone','email','ville','activite','metier','logement','classe','etablissement',
                   'besoins_codes','village2_id','village2_type','notes');
  if inconnus is not null then raise exception 'Champ inconnu : %', inconnus; end if;
  update personnes set
    prenom = case when d ? 'prenom' then nullif(btrim(d->>'prenom'), '') else prenom end,
    nom = case when d ? 'nom' then nullif(btrim(d->>'nom'), '') else nom end,
    sexe = case when d ? 'sexe' then nullif(d->>'sexe', '') else sexe end,
    date_naissance = case when d ? 'date_naissance' then nullif(d->>'date_naissance', '')::date else date_naissance end,
    annee_naissance = case when d ? 'annee_naissance' then nullif(d->>'annee_naissance', '')::int else annee_naissance end,
    lieu_naissance = case when d ? 'lieu_naissance' then nullif(btrim(d->>'lieu_naissance'), '') else lieu_naissance end,
    pays_naissance = case when d ? 'pays_naissance' then nullif(btrim(d->>'pays_naissance'), '') else pays_naissance end,
    village_id = case when d ? 'village_id' then nullif(d->>'village_id', '')::int else village_id end,
    pays_residence = case when d ? 'pays_residence' then nullif(btrim(d->>'pays_residence'), '') else pays_residence end,
    annee_arrivee_france = case when d ? 'annee_arrivee_france' then nullif(d->>'annee_arrivee_france', '')::int else annee_arrivee_france end,
    decede = case when d ? 'decede' then coalesce((d->>'decede')::boolean, false) else decede end,
    date_deces = case when d ? 'date_deces' then nullif(d->>'date_deces', '')::date else date_deces end,
    annee_deces = case when d ? 'annee_deces' then nullif(d->>'annee_deces', '')::int else annee_deces end,
    origine = case when d ? 'origine' then nullif(d->>'origine', '') else origine end,
    origine_precision = case when d ? 'origine_precision' then nullif(btrim(d->>'origine_precision'), '') else origine_precision end,
    origine_consentie_le = case when coalesce((d->>'consentement_origine')::boolean, false) then now() else origine_consentie_le end,
    visibilite = case when d ? 'visibilite' then (d->>'visibilite')::visibilite_personne else visibilite end,
    visibilite_consentie_le = case when coalesce((d->>'consentement_personne')::boolean, false) then now() else visibilite_consentie_le end,
    nom_usage = case when d ? 'nom_usage' then nullif(btrim(d->>'nom_usage'), '') else nom_usage end,
    telephone = case when d ? 'telephone' then nullif(btrim(d->>'telephone'), '') else telephone end,
    email = case when d ? 'email' then nullif(lower(btrim(d->>'email')), '') else email end,
    ville = case when d ? 'ville' then nullif(btrim(d->>'ville'), '') else ville end,
    activite = case when d ? 'activite' then nullif(d->>'activite', '') else activite end,
    metier = case when d ? 'metier' then nullif(btrim(d->>'metier'), '') else metier end,
    logement = case when d ? 'logement' then nullif(d->>'logement', '') else logement end,
    classe = case when d ? 'classe' then nullif(btrim(d->>'classe'), '') else classe end,
    etablissement = case when d ? 'etablissement' then nullif(btrim(d->>'etablissement'), '') else etablissement end,
    besoins_codes = case when d ? 'besoins_codes' then coalesce(array(select jsonb_array_elements_text(d->'besoins_codes')), '{}') else besoins_codes end,
    village2_id = case when d ? 'village2_id' then nullif(d->>'village2_id', '')::int else village2_id end,
    village2_type = case when d ? 'village2_type' then nullif(d->>'village2_type', '') else village2_type end,
    notes = case when d ? 'notes' then nullif(btrim(d->>'notes'), '') else notes end
  where id = p;
end $$;

-- 5. Côté mère : nom de naissance de la mère (« Assempoul Badji »)
create or replace function cote_mere(p uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select initcap(lower(m.nom)) from liens l join personnes m on m.id = l.de_id
   where l.vers_id = p and l.type = 'parent' and coalesce(l.qualite, 'naissance') in ('naissance','adoption')
     and m.sexe = 'F' and coalesce(btrim(m.nom), '') <> ''
   limit 1
$$;

-- 6. Lecture d'une fiche (nouveaux champs + côté mère + 2e village)
create or replace function personne_json(p uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
           'date_naissance', x.date_naissance, 'annee_naissance', x.annee_naissance,
           'lieu_naissance', x.lieu_naissance, 'pays_naissance', x.pays_naissance,
           'village_id', x.village_id, 'village', v.nom, 'village2_id', x.village2_id, 'village2', v2.nom, 'village2_type', x.village2_type,
           'pays_residence', x.pays_residence, 'ville', x.ville,
           'annee_arrivee_france', x.annee_arrivee_france, 'decede', x.decede,
           'date_deces', x.date_deces, 'annee_deces', x.annee_deces,
           'origine', x.origine, 'origine_precision', x.origine_precision,
           'telephone', x.telephone, 'email', x.email, 'activite', x.activite, 'metier', x.metier, 'logement', x.logement,
           'classe', x.classe, 'etablissement', x.etablissement, 'besoins_codes', x.besoins_codes, 'notes', x.notes,
           'cote_mere', cote_mere(x.id),
           'visibilite', x.visibilite, 'est_membre', x.profil_id is not null,
           'mineur', personne_mineure(x.id), 'modifiable', gere_personne(x.id))
    from personnes x left join villages v on v.id = x.village_id left join villages v2 on v2.id = x.village2_id
   where x.id = p;
$$;

-- 7. Nœud de l'arbre : les coordonnées et la situation ne sortent qu'au niveau « complet » (foyer / gestionnaire)
create or replace function noeud_json(p uuid, g int) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x personnes; niv text; vnom text;
begin
  niv := niveau_personne(p);
  select * into x from personnes where id = p;
  select nom into vnom from villages where id = x.village_id;
  if niv = 'complet' then
    return personne_json(p) - 'origine' - 'origine_precision' || jsonb_build_object('generation', g, 'niveau', niv);
  elsif niv = 'defunt' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
             'date_naissance', x.date_naissance, 'annee_naissance', x.annee_naissance,
             'date_deces', x.date_deces, 'annee_deces', x.annee_deces, 'decede', true,
             'village', vnom, 'annee_arrivee_france', x.annee_arrivee_france, 'est_membre', x.profil_id is not null);
  elsif niv = 'membres' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
             'annee_naissance', x.annee_naissance, 'decede', false, 'village', vnom,
             'annee_arrivee_france', x.annee_arrivee_france, 'est_membre', x.profil_id is not null);
  elsif niv = 'mineur' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'mineur', true);
  end if;
  return jsonb_build_object('id', p, 'generation', g, 'niveau', 'masque', 'masque', true);
end $$;

-- 8. Arbre : un lien « alliance » ne fait pas remonter les ancêtres et n'est jamais étiqueté
create or replace function arbre(p_personne uuid default null, p_generations int default 3, p_collateraux boolean default true)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare racine uuid; n int; res jsonb;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  racine := coalesce(p_personne, ma_personne());
  if racine is null then raise exception 'Fiche famille introuvable : complétez d''abord votre fiche.'; end if;
  if niveau_personne(racine) = 'masque' then raise exception 'Cette fiche n''est pas visible.'; end if;
  n := least(greatest(coalesce(p_generations, 3), 1), 6);
  with recursive
    asc_(id, g) as (
      select racine, 0
      union select l.de_id, a.g + 1 from liens l join asc_ a on l.vers_id = a.id where l.type = 'parent' and l.qualite is distinct from 'alliance' and a.g < n),
    desc_(id, g) as (
      select racine, 0
      union select l.vers_id, d.g - 1 from liens l join desc_ d on l.de_id = d.id where l.type = 'parent' and d.g > -n),
    coll as (   -- fratrie toujours ; oncles, tantes, grands-oncles si p_collateraux
      select l.vers_id id, a.g - 1 g from asc_ a join liens l on l.de_id = a.id and l.type = 'parent' and l.qualite is distinct from 'alliance'
       where a.g = 1 or (p_collateraux and a.g >= 2)),
    tous as (select id, g from asc_ union select id, g from desc_ union select id, g from coll),
    conj as (select case when l.de_id = t.id then l.vers_id else l.de_id end id, t.g
               from liens l join tous t on t.id in (l.de_id, l.vers_id) where l.type = 'conjoint'),
    noeuds as (select distinct on (id) id, g from (select * from tous union all select * from conj) x
                order by id, abs(g), g)
  select jsonb_build_object(
           'racine', racine, 'generations', n,
           'noeuds', (select jsonb_agg(noeud_json(id, g) order by g desc) from noeuds),
           'liens', coalesce((select jsonb_agg(jsonb_build_object('de', l.de_id, 'vers', l.vers_id, 'type', l.type,
                               'qualite', case when voit_personne(l.vers_id) and l.qualite is distinct from 'alliance' then l.qualite end))
                      from liens l where l.de_id in (select id from noeuds) and l.vers_id in (select id from noeuds)), '[]'::jsonb))
    into res;
  return res;
end $$;


-- 9. Enfant du conjoint (alliance) : l'autre parent est le parent de naissance
create or replace function ajouter_enfant(p_donnees jsonb, p_autre_parent uuid default null, p_qualite text default 'naissance')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid; p uuid; f uuid; q text := coalesce(p_qualite, 'naissance');
begin
  perform _exiger_membre_adulte();
  moi := _ma_personne_assuree();
  if coalesce(p_donnees->>'date_naissance', '') = '' and coalesce(p_donnees->>'annee_naissance', '') = '' then
    raise exception 'La date de naissance de l''enfant est obligatoire (elle protège les mineurs).';
  end if;
  if q = 'alliance' and p_autre_parent is null then
    raise exception 'Pour un enfant de votre conjoint, choisissez d''abord ce conjoint.';
  end if;
  if p_autre_parent is not null and not exists(select 1 from liens where type = 'conjoint'
        and ((de_id = moi and vers_id = p_autre_parent) or (vers_id = moi and de_id = p_autre_parent))) then
    raise exception 'L''autre parent doit d''abord être enregistré comme conjoint.';
  end if;
  p := _creer_personne(p_donnees, nullif(p_donnees->>'sexe', ''));
  insert into liens (de_id, vers_id, type, qualite) values (moi, p, 'parent', q);
  if p_autre_parent is not null then
    insert into liens (de_id, vers_id, type, qualite)
    values (p_autre_parent, p, 'parent', case when q = 'alliance' then 'naissance' else q end);
  end if;
  if not (select decede from personnes where id = p)
     and (personne_mineure(p) or coalesce((p_donnees->>'au_foyer')::boolean, false)) then
    f := _mon_foyer(true);
    insert into foyer_membres (foyer_id, personne_id, role) values (f, p, 'enfant') on conflict do nothing;
  end if;
  return p;
end $$;

-- 10. Fusion : rien de ce que la famille a rempli ne se perd ; si la fiche gardée est un membre,
--     son profil vide est complété (« sa fiche apparaît déjà remplie »)
create or replace function _fusionner(garder uuid, absorber uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text; l liens; a personnes; g personnes;
begin
  if garder = absorber then return; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  select * into a from personnes where id = absorber;
  for l in select * from liens where de_id = absorber or vers_id = absorber loop
    begin
      if l.de_id = absorber and l.vers_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (garder, l.vers_id, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      elsif l.vers_id = absorber and l.de_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (l.de_id, garder, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      end if;
    exception when others then null;
    end;
  end loop;
  insert into foyer_membres (foyer_id, personne_id, role)
    select foyer_id, garder, role from foyer_membres where personne_id = absorber on conflict do nothing;
  update personnes g set
    sexe = coalesce(g.sexe, a.sexe), village_id = coalesce(g.village_id, a.village_id),
    lieu_naissance = coalesce(g.lieu_naissance, a.lieu_naissance), pays_naissance = coalesce(g.pays_naissance, a.pays_naissance),
    annee_arrivee_france = coalesce(g.annee_arrivee_france, a.annee_arrivee_france),
    annee_naissance = coalesce(g.annee_naissance, a.annee_naissance),
    date_naissance = coalesce(g.date_naissance, a.date_naissance),
    nom = coalesce(g.nom, a.nom), nom_usage = coalesce(g.nom_usage, a.nom_usage),
    telephone = coalesce(g.telephone, a.telephone), email = coalesce(g.email, a.email), ville = coalesce(g.ville, a.ville),
    pays_residence = coalesce(g.pays_residence, a.pays_residence),
    activite = coalesce(g.activite, a.activite), metier = coalesce(g.metier, a.metier), logement = coalesce(g.logement, a.logement),
    classe = coalesce(g.classe, a.classe), etablissement = coalesce(g.etablissement, a.etablissement),
    besoins_codes = case when cardinality(g.besoins_codes) = 0 then a.besoins_codes else g.besoins_codes end,
    village2_id = coalesce(g.village2_id, a.village2_id), village2_type = coalesce(g.village2_type, a.village2_type),
    notes = coalesce(g.notes, a.notes)
   where g.id = garder;
  select * into g from personnes where id = garder;
  if g.profil_id is not null then
    update profils pr set
      date_naissance = coalesce(pr.date_naissance, g.date_naissance),
      telephone = coalesce(nullif(pr.telephone, ''), g.telephone),
      ville = coalesce(nullif(pr.ville, ''), g.ville),
      metier = coalesce(nullif(pr.metier, ''), g.metier),
      nom_usage = coalesce(pr.nom_usage, g.nom_usage),
      activite = coalesce(pr.activite, g.activite),
      logement = coalesce(pr.logement, g.logement),
      village_id = coalesce(pr.village_id, g.village_id),
      village2_id = coalesce(pr.village2_id, g.village2_id),
      village2_type = coalesce(pr.village2_type, g.village2_type)
     where pr.id = g.profil_id;
  end if;
  delete from personnes where id = absorber;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
end $$;

-- 11. Le profil alimente sa fiche de l'arbre (nouveaux champs) ; le 2e village tapé entre dans la base
create or replace function _profils_village2() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if tg_op = 'INSERT' or new.village2 is distinct from old.village2 then
    if village_cle(new.village2) is not null and char_length(btrim(new.village2)) >= 2 then
      new.village2_id := _village_pour(new.village2, new.id);
    elsif coalesce(btrim(new.village2), '') = '' then
      new.village2_id := null;
    end if;
  end if;
  if new.village2_id is not null and (tg_op = 'INSERT' or new.village2_id is distinct from old.village2_id) then
    select nom into new.village2 from villages where id = new.village2_id;
  end if;
  return new;
end $$;
drop trigger if exists profils_village2 on profils;
create trigger profils_village2 before insert or update of village2, village2_id on profils
  for each row execute function _profils_village2();

create or replace function _profils_vers_personne_v3() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text;
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update personnes set nom_usage = new.nom_usage, telephone = coalesce(nullif(new.telephone, ''), telephone),
         ville = coalesce(nullif(new.ville, ''), ville), metier = coalesce(nullif(new.metier, ''), metier),
         activite = new.activite, logement = new.logement,
         village2_id = new.village2_id, village2_type = new.village2_type
   where profil_id = new.id;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return null;
end $$;
drop trigger if exists profils_vers_personne_v3 on profils;
create trigger profils_vers_personne_v3 after insert or update of nom_usage, telephone, ville, metier, activite, logement, village2_id, village2_type
  on profils for each row execute function _profils_vers_personne_v3();

-- 12. Ma lignée : côté père (Kunda) et côté mère (« Assempoul »)
create or replace function ma_lignee() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid; pr profils; v1 text; v2 text;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  moi := ma_personne();
  select * into pr from profils where id = auth.uid();
  select nom into v1 from villages where id = pr.village_id;
  select nom into v2 from villages where id = pr.village2_id;
  return jsonb_build_object('kunda', 'Diémé Kunda', 'cote_mere', case when moi is null then null else cote_mere(moi) end,
                            'afficher_cote_mere', pr.afficher_cote_mere,
                            'village', v1, 'village2', v2, 'village2_type', pr.village2_type);
end $$;

-- 13. Mes oncles : les membres (qui ont accepté le répertoire) portant le nom de naissance de ma mère
create or replace function mes_oncles()
returns table(id uuid, prenom text, nom text, ville text, village text, metier text)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare moi uuid; m text;
begin
  perform _exiger_membre_adulte();
  if not (porte_la_carte() or est_gouvernement()) then raise exception 'Réservé aux porteurs de la carte.'; end if;
  moi := ma_personne();
  m := case when moi is null then null else cote_mere(moi) end;
  if m is null then return; end if;
  return query
    select p.id, p.prenom, p.nom, p.ville, coalesce(v.nom, p.village), p.metier
      from profils p left join villages v on v.id = p.village_id
     where p.visible_annuaire and p.charte_signee_le is not null
       and p.date_naissance is not null and p.date_naissance <= current_date - interval '18 years'
       and p.foyer_parent_id is null and p.statut is distinct from 'suspendue' and p.id <> auth.uid()
       and village_cle(p.nom) = village_cle(m)
     order by p.date_naissance, p.prenom
     limit 200;
end $$;

-- 14. Répertoire : côté mère affiché si la personne l'accepte
drop function if exists repertoire(text, text, text, int, text, text, int, int);
create function repertoire(p_recherche text default null, p_ville text default null, p_departement text default null,
                           p_village_id int default null, p_competence text default null, p_langue text default null,
                           p_limite int default 50, p_decalage int default 0)
returns table(id uuid, prenom text, nom text, ville text, departement text, village text, metier text,
              competences text[], langues text[], precisions text, cote_mere text, village2 text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q text;
begin
  perform _exiger_membre_adulte();
  if not (porte_la_carte() or est_gouvernement()) then raise exception 'Le répertoire est réservé aux porteurs de la carte.'; end if;
  q := '%' || replace(replace(replace(btrim(coalesce(p_recherche, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select p.id, p.prenom, p.nom, p.ville, p.departement, coalesce(v.nom, p.village), p.metier,
           p.competences_codes, p.langues_codes, p.competences,
           case when p.afficher_cote_mere then (select cote_mere(x.id) from personnes x where x.profil_id = p.id) end,
           v2.nom
      from profils p left join villages v on v.id = p.village_id left join villages v2 on v2.id = p.village2_id
     where p.visible_annuaire
       and p.charte_signee_le is not null
       and p.date_naissance is not null
       and p.date_naissance <= current_date - interval '18 years'
       and p.foyer_parent_id is null
       and p.statut is distinct from 'suspendue'
       and p.id <> auth.uid()
       and (p_recherche is null or (coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'') || ' ' || coalesce(p.metier,'')) ilike q)
       and (p_ville is null or p.ville ilike p_ville)
       and (p_departement is null or p.departement = p_departement)
       and (p_village_id is null or p.village_id = p_village_id or p.village2_id = p_village_id)
       and (p_competence is null or p_competence = any(p.competences_codes))
       and (p_langue is null or p_langue = any(p.langues_codes))
     order by p.nom, p.prenom
     limit least(greatest(coalesce(p_limite, 50), 1), 100) offset greatest(coalesce(p_decalage, 0), 0);
end $$;

revoke all on function cote_mere(uuid), ma_lignee(), mes_oncles(), repertoire(text, text, text, int, text, text, int, int),
  _profils_village2(), _profils_vers_personne_v3() from public, anon;
grant execute on function ma_lignee(), mes_oncles(), repertoire(text, text, text, int, text, text, int, int) to authenticated;
