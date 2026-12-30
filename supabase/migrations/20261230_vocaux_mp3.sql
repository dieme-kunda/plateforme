-- Vocaux lisibles partout (30/12/2026) : le rangement « vocaux » accepte aussi le MP3.
--
-- Pourquoi : Chrome (Android, ordinateur) et Firefox enregistrent en WebM/Opus, que l'iPhone ne lit pas dans un lecteur
-- audio (Safari iOS). Le front convertit désormais ces enregistrements en MP3 (lisible sur tous les téléphones et
-- ordinateurs) avant l'envoi. Le seau « vocaux » accepte déjà le type audio/mpeg (allowed_mime_types) ; seules deux
-- règles de la base n'acceptent pas encore l'extension « .mp3 » :
--   - _l14_depot_permis (règle de dépôt du stockage) ;
--   - _messages_piece_garde (contrôle du message qui porte la pièce).
-- Ce script ajoute « mp3 » à la liste des extensions des vocaux, et rien d'autre. Il réécrit la définition EN PLACE
-- (définition courante lue dans la base) : aucune autre ligne des deux fonctions ne change. Rejouable sans effet.
-- Sans ce script, le front envoie l'enregistrement d'origine (comme avant) : rien ne casse, seule la conversion manque.
--
-- Empreintes attendues avant (production = bac à sable, vérifié le 30/12) :
--   _l14_depot_permis      5ced066b3b5497699ecb978b8720c47b
--   _messages_piece_garde  0de0f57f93f78c34c1f94384b77ed293
do $$
declare
  f text; def text; neuf text; avant text; n int;
begin
  foreach f in array array['_l14_depot_permis', '_messages_piece_garde'] loop
    select pg_get_functiondef(p.oid) into def
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = f;
    if def is null then raise exception 'Fonction % absente.', f; end if;
    if position('(webm|ogg|m4a|mp4|aac|mp3)' in def) > 0 then
      raise notice '% : déjà à jour.', f; continue;
    end if;
    n := (length(def) - length(replace(def, '(webm|ogg|m4a|mp4|aac)', ''))) / length('(webm|ogg|m4a|mp4|aac)');
    if n <> 1 then raise exception '% : liste des extensions des vocaux trouvée % fois (1 attendue) : rien n''est changé.', f, n; end if;
    avant := md5(def);
    neuf := replace(def, '(webm|ogg|m4a|mp4|aac)', '(webm|ogg|m4a|mp4|aac|mp3)');
    execute neuf;
    raise notice '% : mp3 ajouté (avant %).', f, avant;
  end loop;
end $$;
