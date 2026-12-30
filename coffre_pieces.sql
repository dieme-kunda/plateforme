-- =====================================================================================================================
-- coffre_pieces.sql : LE COFFRE CONFIDENTIEL des demandes (décision du président, 29/12 : « recevoir, mais contrôlé »).
-- Ordre de production : …, notifications_plafond, demandes_defauts (0969a7b5…), messagerie_defauts (bc33817e…), PUIS CE LOT.
-- Idempotent (on peut le passer deux fois), begin/commit, gardes md5 sur chaque fonction remplacée.
-- Retour arrière : coffre_pieces.retour_arriere.sql (fonctions d'avant à l'octet près ; les tables du coffre sont GARDÉES, fermées :
-- coffre_numeros contient des numéros retirés des textes). À passer APRÈS adresse_postale.retour_arriere.sql.
--
-- Jusqu'ici la plateforme essayait de BLOQUER RIB, carte Vitale, IBAN, n° de sécurité sociale (et le blocage était troué :
-- un IBAN tapé dans la description passait, un « RIB_….pdf » passait en « Autre pièce »). On change de logique :
--  1. RECEVOIR dans un coffre : toute pièce autre que CV, lettre de motivation ou photo (identité, état civil, justificatif,
--     courrier, RIB, attestation de sécurité sociale, autre), et toute pièce d'une demande de santé, est « confidentielle ».
--     Elle n'est lisible que par la famille, le RÉFÉRENT de la demande et le RESPONSABLE du pôle, ou à défaut son ADJOINT
--     (seulement quand le pôle n'a pas de responsable en poste ; décision du président, 29/12) — jamais tout le pôle, jamais
--     le gouvernement par défaut — et pour l'équipe seulement après l'ENGAGEMENT DE CONFIDENTIALITÉ signé dans l'application.
--  2. NUMÉROS TAPÉS EN CLAIR (IBAN, RIB, n° de sécurité sociale) dans une demande ou un message : retirés du texte (remplacés par
--     « [numéro de compte protégé] » / « [n° de sécurité sociale protégé] ») et rangés dans le coffre (coffre_numeros).
--     L'IBAN de la maison (reglages.iban_dk) n'est jamais retiré.
--  3. JOURNAL : chaque ouverture, téléchargement, affichage de numéro, retrait, masquage et effacement est noté (coffre_journal)
--     et la famille le voit (coffre_contenu). Un fichier du coffre ne s'ouvre qu'avec un « ticket » de 2 minutes posé par
--     coffre_ouvrir (qui écrit le journal) : la règle du stockage le vérifie. Journal gardé 12 mois (CNIL : 6 mois à 1 an).
--  4. EFFACEMENT : coffre_purger (pg_cron, chaque nuit) efface pièces, numéros ET précisions N jours après la clôture
--     (reglages.coffre_delai_jours, 30 par défaut). Les fichiers sont détruits par /api/menage (toujours, même en « essai »).
--     La famille peut « Retirer » sa pièce ou son numéro à tout moment ; le référent peut « Effacer maintenant » après la démarche.
--  5. « MASQUER CE PASSAGE » (équipe qui lit la demande, ou la famille pour son propre texte) : un numéro ou un détail de santé
--     tapé en clair est retiré du texte et des notifications déjà créées ; un détail de santé hors demande de santé n'est gardé nulle part.
--  6. « MODIFIER MA DEMANDE » tant que personne ne l'a prise (modifier_ma_demande).
--  7. RESTENT REFUSÉS, des deux côtés (famille ET équipe), y compris dans les notifications : le NUMÉRO DE CARTE BANCAIRE complet
--     (PCI-DSS) et le MONTANT DE LA DOT (règle de la maison). Ne sont plus refusés les mots normaux : « carte Vitale », « RIB »,
--     « préfecture », « titre de séjour », « récépissé de déclaration de vol »… Restent refusés : casier judiciaire, mot de passe
--     ou code, religion, et (hors demande de santé) les documents médicaux.
--  8. (vérification 2) une seule garde (_coffre_garde_libre : carte, dot, numéros) sur tous les textes libres de l'équipe et des
--     partenaires (avocate, compte rendu, tâches, motif « à refaire », pièce demandée, courrier extérieur, notes) ; le texte
--     d'une demande et close_le ne se modifient plus en direct par l'API ; la chronologie du deuil masque les pièces du coffre ;
--     « Mes données » rend les précisions ; coffre_noter_envoi réservé au serveur ; ouverture : journal après le lien signé.
-- Aucune notification envoyée par ce lot. Rattrapage : les numéros déjà tapés en clair (demandes, messages, notifications)
-- passent au coffre ; un numéro de carte déjà écrit est retiré sans être gardé.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public._demande_message_garde()',                      '2847a3302838069fc774498a4a79cfe4'),
      ('public._bo_garde_texte(text)',                         '2153e561d671080c920a9a46b188237a'),
      ('public._piece_interdite(text)',                        'f68356b8d8c745c583cf1cd1e8a46c02'),
      ('public._libelle_interdit(text)',                       '37fcf30c7da5f38f5d96eedc7040af40'),
      ('public.demander_piece(uuid,text,text)',                '1f4ec701536c33bf89cbb8ef965dca79'),
      ('public.envoyer_reponse(uuid,text,text,uuid[],uuid)',   '5545d9c109de00b104fccba92c5cdf20'),
      ('public.modifier_reponse_differee(uuid,text)',          '413b7af8f757d685698309f23dfdb100'),
      ('public.fichiers_a_effacer()',                          '399cac9a6d7c68ed1144d1f14bba1cef'),
      ('public.fichiers_effaces(text[])',                      '152e511941042d38ad5cb7cdcbd4c843'),
      ('public._bo_trg_message_garde()',                       '97cab2787d178fd250639199a6c71aa0'),
      ('public._demande_json(public.demandes,text,boolean)',   '653328777ebc70558faf1f2db8a5d2a0'),
      ('public.courrier_a_envoyer(uuid)',                      '6cdf73001e03985ee2c9426b62cbfd14'),
      ('public.courrier_de_demande(uuid)',                     'a536b01fe4e9144a4accef59608e0ec9'),
      ('public.prochaine_etape(uuid)',                         '860a6154da45c1b346ea420ea0e9f3d8'),
      ('public.deuil_chronologie(uuid)',                       '50ae1d2e7ffab183a2f74b97da96d7b7'),
      ('public.mes_donnees()',                                 '10715431508d4fd67241622ab78eafeb'),
      ('public._demandes_referent_controle()',                 '680ec6427c3e48be4aa2683c9efd99c9')) v(sig, avant) loop
    if to_regprocedure(r.sig) is null then
      raise exception 'coffre_pieces : % manque. Appliquer d''abord demandes_defauts et messagerie_defauts.', r.sig;
    end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    -- déjà passé : la fonction porte la marque de ce lot
    if h <> r.avant and position('(coffre_pieces)' in pg_get_functiondef(r.sig::regprocedure)) = 0 then
      raise exception 'coffre_pieces : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  if to_regprocedure('public.marquer_demande_lue(uuid)') is null then
    raise exception 'coffre_pieces : appliquer d''abord messagerie_defauts.sql.';
  end if;
  if to_regclass('public.demande_message_objets') is null then
    raise exception 'coffre_pieces : appliquer d''abord demandes_defauts.sql.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Reconnaître les numéros (mêmes règles que _numero_sensible)
create or replace function public._coffre_iban_longueur(p text) returns integer
language sql immutable set search_path = public, pg_temp as $$
  select n from (values ('FR',27),('MC',27),('SN',28),('CI',28),('ML',28),('BF',28),('BJ',28),('NE',28),('TG',28),
    ('GW',25),('MR',27),('CM',27),('GA',27),('CG',27),('TD',27),('CF',27),('GQ',27),('MA',28),('DZ',26),('TN',24),
    ('BE',16),('DE',22),('ES',24),('IT',27),('PT',25),('GB',22),('IE',22),('NL',18),('LU',20),('CH',21),('AT',20),
    ('DK',18),('SE',24),('NO',15),('FI',18),('PL',28),('GR',27),('RO',24),('CZ',24),('HU',28),('SK',24),('SI',19),
    ('HR',21),('BG',22),('EE',20),('LV',21),('LT',20),('CY',28),('MT',31),('IS',26),('LI',21),('SM',27),('AD',24)) v(pays, n)
   where pays = upper(p);
$$;

create or replace function public._coffre_iban_ok(x text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select x ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]+$' and length(regexp_replace(x, '[^0-9]', '', 'g')) >= 12
     and (select string_agg(case when c ~ '[0-9]' then c else (ascii(c) - 55)::text end, '' order by o)
            from regexp_split_to_table(substr(x, 5) || substr(x, 1, 4), '') with ordinality as r(c, o))::numeric % 97 = 1;
$$;

create or replace function public._coffre_rib_ok(x text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select x ~ '^[0-9]{23}$' and (89 * substr(x, 1, 5)::numeric + 15 * substr(x, 6, 5)::numeric
         + 3 * substr(x, 11, 11)::numeric + substr(x, 22, 2)::numeric) % 97 = 0;
$$;

create or replace function public._coffre_nir_ok(x text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select case
    when x ~ '^[12][0-9]{2}(0[1-9]|1[0-2]|20|3[0-9]|4[0-2])([0-9]{2}|2A|2B)[0-9]{6}$' then true
    when x ~ '^[12][0-9]{2}(0[1-9]|1[0-2]|20|3[0-9]|4[0-2])([0-9]{2}|2A|2B)[0-9]{8}$' then
      97 - (replace(replace(substr(x, 1, 13), '2A', '19'), '2B', '18')::numeric % 97) = substr(x, 14, 2)::numeric
    else false end;
$$;

create or replace function public._coffre_carte_ok(d text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  -- (vérification) toute suite de 13 à 19 chiffres valide au contrôle de Luhn qui commence par 2 à 6 (Visa, Mastercard,
  -- Maestro, Bancontact, Diners, Mir, Amex, CB…), sans liste de réseaux. Exceptions : 13 chiffres seulement si Visa (4…),
  -- 14 chiffres seulement si Diners (300-305, 36, 38, 39) : un SIRET (14 chiffres, Luhn) ou un n° fiscal (13) n'est pas une carte.
  select d ~ '^[2-6][0-9]{12,18}$'
     and (length(d) <> 13 or d ~ '^4')
     and (length(d) <> 14 or d ~ '^3(0[0-5]|[689])')
     and (select sum(case when (length(d) - o) % 2 = 1
                          then (case when 2 * x > 9 then 2 * x - 9 else 2 * x end) else x end) % 10 = 0
            from (select o, substr(d, o, 1)::int x from generate_series(1, length(d)) o) s);
$$;

-- Les numéros d'un texte, avec leur place exacte (pour les retirer sans toucher au reste).
-- genre : iban | rib | nir | carte. L'IBAN de la maison (reglages.iban_dk) n'est jamais rendu.
create or replace function public._coffre_reperer(t text)
returns table(genre text, debut integer, fin integer, valeur text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  n int := coalesce(char_length(t), 0);
  i int := 1; j int; k int; kp int; c text; prev text; acc text; nsep int; lng int; fins int[]; bornes int[]; maison text; plus boolean;
  groupes int[]; suite boolean; telephone boolean; g int;
  -- séparateurs : espace, point, tiret, « / », tabulation, saut de ligne, espaces insécables, caractères invisibles
  sep constant text := '[ ./' || chr(9) || chr(10) || chr(13) || chr(160) || chr(173) || chr(8203) || chr(8204) || chr(8205) || chr(8239) || chr(8288) || chr(65279) || '-]';
begin
  if n < 13 or char_length(regexp_replace(t, '[^0-9]', '', 'g')) < 12 then return; end if;
  maison := upper(regexp_replace(coalesce((select r.valeur from reglages r where r.cle = 'iban_dk'), ''), '[^A-Za-z0-9]', '', 'g'));
  while i <= n loop
    c := substr(t, i, 1);
    prev := case when i > 1 then substr(t, i - 1, 1) else ' ' end;
    -- IBAN : deux lettres (pays), deux chiffres, puis la longueur du pays, espaces / points / tirets permis
    -- (contre-vérification, B1) une lettre juste avant est permise (« IBANFR76… ») : le pays, la longueur et la clé 97 restent exigés
    if c ~ '[A-Za-z]' and prev !~ '[0-9]' and substr(t, i, 4) ~ '^[A-Za-z]{2}[0-9]{2}$' then
      lng := _coffre_iban_longueur(substr(t, i, 2));
      if lng is not null then
        acc := ''; j := i; nsep := 0;
        while j <= n and char_length(acc) < lng loop
          c := substr(t, j, 1);
          if c ~ '[A-Za-z0-9]' then acc := acc || upper(c); nsep := 0;
          elsif c ~ sep and nsep < 4 then nsep := nsep + 1;
          else exit; end if;
          j := j + 1;
        end loop;
        if char_length(acc) = lng and (j > n or substr(t, j, 1) !~ '[A-Za-z0-9]') and _coffre_iban_ok(acc) then
          if acc <> maison then
            genre := 'iban'; debut := i; fin := j - 1; valeur := acc; return next;
          end if;
          i := j; continue;
        end if;
      end if;
    end if;
    -- Suite de chiffres (séparateurs permis) : RIB (23), n° de sécurité sociale (13 ou 15, 2A/2B), carte (13 à 19, Luhn)
    if c ~ '[0-9]' and prev !~ '[0-9]' then
      -- (vérification 3, I1) une suite écrite juste après « + » est un téléphone (indicatif) : ni carte ni n° de sécurité sociale
      telephone := prev = '+';
      acc := ''; j := i; nsep := 0; fins := '{}'; bornes := '{}';
      while j <= n and char_length(acc) < 23 loop
        c := substr(t, j, 1);
        if c ~ '[0-9]'
           or (char_length(acc) = 6 and upper(c) in ('A', 'B') and acc ~ '^[12][0-9]{2}(0[1-9]|1[0-2]|20|3[0-9]|4[0-2])2$') then
          acc := acc || upper(c); nsep := 0; fins := fins || j;
        elsif c ~ sep and nsep < 4 and acc <> '' then
          if nsep = 0 then bornes := bornes || char_length(acc); end if;   -- fin d'un groupe de chiffres
          nsep := nsep + 1;
        else exit; end if;
        j := j + 1;
      end loop;
      k := char_length(acc);
      if not (k = any(bornes)) then bornes := bornes || k; end if;   -- la fin de la suite ferme le dernier groupe
      plus := k = 23 and j <= n and substr(t, j, 1) ~ '[0-9]';
      if telephone then i := coalesce(fins[greatest(k, 1)], i) + 1; continue; end if;
      if not plus then
        -- (vérification finale, m1) un RIB s'écrit en un bloc ou en 5-5-11-2 : deux téléphones accolés n'en sont pas un
        select array_agg(x.d order by x.b) into groupes from (select b, b - coalesce(lag(b) over (order by b), 0) d from unnest(bornes) b where b <= k) x;
        -- (contre-vérification, B1) un RIB recopié groupé par 4 (4-4-4-4-4-3) est reconnu aussi
        if k = 23 and groupes in (array[23], array[5,5,11,2], array[4,4,4,4,4,3]) and _coffre_rib_ok(acc) then
          genre := 'rib'; debut := i; fin := fins[k]; valeur := acc; return next; i := fins[k] + 1; continue;
        elsif k in (13, 15) and _coffre_nir_ok(acc) then
          genre := 'nir'; debut := i; fin := fins[k]; valeur := acc; return next; i := fins[k] + 1; continue;
        -- (contre-vérification, I3) la suite entière aussi doit être groupée comme une carte : deux numéros nationaux accolés
        -- (« 60 57 43 33/60 13 17 93 ») n'en sont pas une
        elsif k between 13 and 19 and _coffre_carte_ok(acc)
              and (groupes in (array[k], array[4,6,5], array[4,6,4])
                   or (groupes[array_length(groupes, 1)] between 1 and 4
                       and not exists (select 1 from unnest(groupes[1:array_length(groupes, 1) - 1]) gg where gg <> 4))) then
          genre := 'carte'; debut := i; fin := fins[k]; valeur := acc; return next; i := fins[k] + 1; continue;
        end if;
      end if;
      -- (vérification 2, E1) la suite entière n'est rien : essayer les débuts qui finissent à une frontière de groupe
      -- (carte suivie de la date d'expiration ou du cryptogramme, n° de sécurité sociale suivi d'un téléphone).
      -- Ordre : n° de sécurité sociale (15 puis 13), puis carte (19 à 13, Luhn).
      -- (vérification 3, I1) le début doit être GROUPÉ comme le numéro qu'il prétend être : n° de sécurité sociale en un bloc,
      -- en 1-2-2-2-3-3(-2) ou 13 + 2 ; carte en un bloc, en groupes de 4 (le dernier de 1 à 4), en 4-6-5 (Amex) ou 4-6-4 (Diners),
      -- suivie de 7 chiffres au plus (date d'expiration, cryptogramme). Deux téléphones côte à côte ne sont donc pas une carte.
      suite := plus or (j <= n and substr(t, j, 6) ~ ('^' || sep || '{1,4}[0-9]'));
      kp := null;
      foreach lng in array array[15, 13] loop
        if kp is null and lng < k and lng = any(bornes) and _coffre_nir_ok(left(acc, lng)) then
          select array_agg(x.d order by x.b) into groupes from (select b, b - coalesce(lag(b) over (order by b), 0) d from unnest(bornes) b where b <= lng) x;
          if groupes in (array[lng], array[1,2,2,2,3,3], array[1,2,2,2,3,3,2], array[13,2]) then kp := lng; genre := 'nir'; end if;
        end if;
      end loop;
      if kp is null and not suite then
        for lng in reverse 19 .. 13 loop
          if kp is null and lng < k and k - lng <= 7 and lng = any(bornes) and _coffre_carte_ok(left(acc, lng)) then
            select array_agg(x.d order by x.b) into groupes from (select b, b - coalesce(lag(b) over (order by b), 0) d from unnest(bornes) b where b <= lng) x;
            if groupes in (array[lng], array[4,6,5], array[4,6,4])
               or (groupes[array_length(groupes, 1)] between 1 and 4
                   and not exists (select 1 from unnest(groupes[1:array_length(groupes, 1) - 1]) gg where gg <> 4)) then
              kp := lng; genre := 'carte';
            end if;
          end if;
        end loop;
      end if;
      if kp is not null then
        debut := i; fin := fins[kp]; valeur := left(acc, kp); return next; i := fins[kp] + 1; continue;
      end if;
      i := coalesce(fins[greatest(k, 1)], i) + 1; continue;
    end if;
    i := i + 1;
  end loop;
end $$;

create or replace function public._coffre_carte(t text) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select t is not null and exists (select 1 from _coffre_reperer(t) x where x.genre = 'carte');
$$;

-- Le MONTANT de la dot (règle de la maison). (vérification 2) Compte comme montant, si le mot « dot » est dans le texte :
--  - une monnaie ou un multiplicateur à 8 mots au plus du mot « dot » : €, $, euros, FCFA, F, francs, dollars, mille, million,
--    milliard, « 50k », « 1500 balles », « cinq briques », un montant en lettres (« cinq cent mille ») ;
--  - un nombre nu d'au moins 3 chiffres juste après « dot » (« dot : 500 000 », « la dot sera de 1500 »), ou annoncé par
--    « sera / est / vaut / fait / montant / somme » dans le texte (« … ce sera 500 000 ») ;
--  - jamais : téléphone (06…, +221…, 0033…), code postal (« 93110 Rosny », « (93110) »), n° de rue, n° de dossier DOS-…, année,
--    heure, date, numéros repérés (IBAN…), un nombre suivi d'une unité (150 personnes, 120 km, 100 ans) ou précédé de
--    salle / appartement / porte / bus / code / n° / étage…
create or replace function public._coffre_dot_montant(t text) returns boolean
language plpgsql stable set search_path = public, pg_temp as $$
declare s text; m text[]; i int; j int; k int; n int; pos_dot int[] := '{}'; w text; prev text; prev2 text; suiv text; r record; ok boolean;
        nombres constant text := '^(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|vingts|trente|quarante|cinquante|soixante|cent|cents)$';
        monnaies constant text[] := array['€','$','euro','euros','eur','fcfa','cfa','xof','franc','francs','dollar','dollars','usd','mille','milles','million','millions','milliard','milliards'];
        argot constant text[] := array['k','balles','balle','briques','brique','patates','batons'];
        liens constant text[] := array['de','d','du','est','sera','serait','a','s','eleve','elevera','fixee','fixe','fait','vaut','montant','la','le','ce','c','environ','egale','egal'];
        annonces constant text[] := array['sera','est','serait','vaut','fait','fera','montant','somme','etait'];
        unites constant text[] := array['personnes','personne','invites','invitees','convives','gens','km','kilometres','metres','m','m2','ans','an','places','minutes','min','jours','mois','familles','enfants','chaises','tables','kg','grammes','litres','pages','heures','h','eme','e','er','ere'];
        prefixes constant text[] := array['salle','appartement','appart','appt','apt','porte','bus','code','n','no','num','numero','ligne','chambre','bureau','etage','batiment','bat','lot','escalier','tram','metro','rn','rd','route','boite','bp','cs','vol','train','quai','voie','digicode','interphone','poste','tel','telephone','dossier','reference','ref','km'];
        -- (vérification 3) un montant qui chiffre AUTRE CHOSE (« facture de 150 euros pour la salle de la dot ») ne compte pas
        frais constant text[] := array['facture','factures','loyer','location','salle','traiteur','repas','billet','billets','transport','transports','robe','tenue','tenues','essence','taxi','avion','hotel','nourriture','boissons','musique','dj','photographe','decoration','courses','cadeau','cadeaux','bus','train'];
begin
  if t is null or t !~* 'dot' then return false; end if;
  s := lower(translate(t, 'ÀÂÄÁÉÈÊËÎÏÔÖÙÛÜÇàâäáéèêëîïôöùûüç', 'AAAAEEEEIIOOUUUCaaaaeeeeiioouuuc'));
  if s !~ '\mdots?\M' then return false; end if;
  -- les numéros repérés (IBAN, RIB, n° de sécurité sociale, carte) ne sont pas des montants
  if char_length(s) = char_length(t) then
    for r in select * from _coffre_reperer(t) loop
      s := substr(s, 1, r.debut - 1) || repeat(' ', r.fin - r.debut + 1) || substr(s, r.fin + 1);
    end loop;
  end if;
  -- ce qui n'est pas un montant
  s := regexp_replace(s, '\mdos-[0-9]{4}-[0-9]{4}\M', ' ', 'g');                                  -- n° de dossier
  s := regexp_replace(s, '(\+|00)[0-9]{2,3}([ .-]?[0-9]{1,3}){3,6}', ' ', 'g');                    -- téléphone international
  s := regexp_replace(s, '\m0[1-9]([ .-]?[0-9]{2}){4}\M', ' ', 'g');                              -- téléphone français
  s := regexp_replace(s, '\m[0-9]{5}\s+[a-z]', ' x', 'g');                                         -- code postal + ville
  s := regexp_replace(s, '\(\s*[0-9]{5}\s*\)', ' ', 'g');                                          -- (93110)
  s := regexp_replace(s, '\m[0-9]{1,4}\s*(bis|ter)?\s*,?\s*(rue|avenue|av|bd|boulevard|place|chemin|allee|impasse|route|quai|cours|square|residence|bat|batiment)\M', ' ', 'g');
  s := regexp_replace(s, '\m(19|20)[0-9]{2}\M', ' ', 'g');                                          -- année
  s := regexp_replace(s, '\m[0-9]{1,2}\s*(h|:)\s*[0-9]{0,2}\M', ' ', 'g');                        -- heure
  s := regexp_replace(s, '\m[0-9]{1,2}[/.-][0-9]{1,2}([/.-][0-9]{2,4})?\M', ' ', 'g');              -- date
  s := regexp_replace(s, '([0-9]) (?=[0-9]{3}\M)', '\1', 'g');                                      -- « 1 500 » -> « 1500 »
  s := regexp_replace(s, '([0-9])\.(?=[0-9]{3}\M)', '\1', 'g');
  s := regexp_replace(s, '([0-9])([a-z])', '\1 \2', 'g');                                          -- « 300000fcfa », « 50k »
  s := replace(replace(s, '€', ' € '), '$', ' $ ');
  m := regexp_split_to_array(btrim(regexp_replace(s, '[^a-z0-9€$]+', ' ', 'g')), ' ');
  n := coalesce(array_length(m, 1), 0);
  for i in 1 .. n loop
    if m[i] = 'dot' then pos_dot := pos_dot || i; end if;   -- « dots » (anglais : polka dots) ne compte pas
  end loop;
  if pos_dot = '{}' then return false; end if;
  for i in 1 .. n loop
    w := m[i]; prev := case when i > 1 then m[i - 1] else '' end; prev2 := case when i > 2 then m[i - 2] else '' end;
    suiv := case when i < n then m[i + 1] else '' end;
    -- monnaie, multiplicateur, argot, montant en lettres : à 8 mots au plus du mot « dot »
    if w = any(monnaies)
       or (w = any(argot) and (prev ~ '^[0-9]+$' or prev ~ nombres))
       or (w = 'f' and (prev ~ '^[0-9]+$' or prev ~ nombres or prev in ('mille', 'million', 'millions')))
       or (w in ('cent', 'cents') and (prev ~ nombres or prev ~ '^[0-9]+$')) then
      foreach j in array pos_dot loop
        if abs(i - j) <= 8 then
          ok := true;
          for k in greatest(least(i, j) + 1, 1) .. greatest(i, j) - 1 loop if m[k] = any(frais) then ok := false; end if; end loop;
          for k in greatest(i - 3, 1) .. i - 1 loop if m[k] = any(frais) then ok := false; end if; end loop;
          if ok then return true; end if;
        end if;
      end loop;
    end if;
    -- nombre nu d'au moins 3 chiffres
    if w ~ '^[0-9]{3,}$' and not (suiv = any(unites)) and not (prev = any(prefixes)) and not (prev2 = any(prefixes) and prev = any(annonces)) then
      -- juste après « dot » (seulement des mots de liaison entre les deux)
      foreach j in array pos_dot loop
        if j < i and i - j <= 4 then
          ok := true;
          for k in j + 1 .. i - 1 loop if not (m[k] = any(liens)) then ok := false; end if; end loop;
          if ok then return true; end if;
        end if;
      end loop;
      -- annoncé (« ce sera 500 000 », « le montant 300000 ») dans un texte qui parle de la dot
      if prev = any(annonces) then return true; end if;
    end if;
  end loop;
  return false;
end $$;

-- Questions qui ne se posent jamais (même à l'équipe) : mot de passe / code, religion, nationalité.
create or replace function public._coffre_question_interdite(t text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  with a as (
    select btrim(regexp_replace(replace(replace(lower(translate(coalesce(t, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''''),
           '[^a-z0-9'']+', ' ', 'g')) as s
  ), b as (select s as mots, replace(replace(s, ' ', ''), '''', '') as colle from a)
  select mots ~ '\mreligions?\M'
      or mots ~ '\m(votre|vos|ta|tes|ton|sa|ses|leur|leurs) nationalites?\M'
      or mots ~ '\mquelles? (est |sont )?(votre |ta |vos |tes )?nationalites?\M'
      or colle ~ '(codepin|codesecret|codeconfidentiel|codedacces|cryptogramme)'
      or colle ~ '(envoy|donn|communiqu|transmet|indiqu|ecriv|precis|dites|confirm|rappel)[a-z]{0,6}(nous|moi)?(votre|vos|ton|tes)mots?depasse'
      or colle ~ 'quel(le)?s?(est|sont)(votre|vos|ton|tes)mots?depasse'
  from b;
$$;

create or replace function public._coffre_etiquette(p_genre text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_genre when 'nir' then '[n° de sécurité sociale protégé]' when 'carte' then '[numéro de carte retiré]'
                      else '[numéro de compte protégé]' end;
$$;

create or replace function public._coffre_apercu(p_genre text, v text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_genre
    when 'iban' then 'IBAN ' || left(v, 4) || ' … ' || right(v, 3)
    when 'rib'  then 'RIB … ' || right(v, 4)
    when 'nir'  then 'N° de sécurité sociale … ' || right(v, 2)
    when 'sante' then 'Détail de santé'
    else 'Passage masqué' end;
$$;

-- Retire les numéros d'un texte. p_cartes : retirer aussi un numéro de carte (rattrapage ; jamais gardé).
create or replace function public._coffre_masquer(p text, p_cartes boolean default false, out texte text, out numeros jsonb, out carte boolean)
language plpgsql stable set search_path = public, pg_temp as $$
declare r record; t text := p;
begin
  numeros := '[]'::jsonb; carte := false; texte := p;
  if p is null or char_length(p) < 13 then return; end if;
  for r in select * from _coffre_reperer(p) x order by x.debut desc loop
    if r.genre = 'carte' then
      carte := true;
      if not p_cartes then continue; end if;
      t := substr(t, 1, r.debut - 1) || _coffre_etiquette('carte') || substr(t, r.fin + 1);
      continue;
    end if;
    t := substr(t, 1, r.debut - 1) || _coffre_etiquette(r.genre) || substr(t, r.fin + 1);
    numeros := numeros || jsonb_build_array(jsonb_build_object('genre', r.genre, 'valeur', r.valeur, 'apercu', _coffre_apercu(r.genre, r.valeur)));
  end loop;
  texte := t;
end $$;

-- Tous les textes d'une valeur jsonb (réponses), à toute profondeur
create or replace function public._coffre_textes_jsonb(j jsonb) returns text
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(string_agg(v #>> '{}', ' '), '') from jsonb_path_query(coalesce(j, 'null'::jsonb), 'strict $.**') v
   where jsonb_typeof(v) = 'string';
$$;

-- Retire les numéros de toutes les chaînes d'une valeur jsonb, à toute profondeur
create or replace function public._coffre_masquer_jsonb(j jsonb, p_cartes boolean default false, out valeur jsonb, out numeros jsonb)
language plpgsql stable set search_path = public, pg_temp as $$
declare k text; v jsonb; r record; m record;
begin
  numeros := '[]'::jsonb; valeur := j;
  if j is null then return; end if;
  if jsonb_typeof(j) = 'string' then
    select * into m from _coffre_masquer(j #>> '{}', p_cartes); valeur := to_jsonb(m.texte); numeros := m.numeros;
  elsif jsonb_typeof(j) = 'object' then
    valeur := '{}'::jsonb;
    for k, v in select x.key, x.value from jsonb_each(j) x loop
      select * into r from _coffre_masquer_jsonb(v, p_cartes);
      valeur := valeur || jsonb_build_object(k, r.valeur); numeros := numeros || r.numeros;
    end loop;
  elsif jsonb_typeof(j) = 'array' then
    valeur := '[]'::jsonb;
    for v in select x.value from jsonb_array_elements(j) x loop
      select * into r from _coffre_masquer_jsonb(v, p_cartes);
      valeur := valeur || jsonb_build_array(r.valeur); numeros := numeros || r.numeros;
    end loop;
  end if;
end $$;

-- Remplace un passage dans toutes les chaînes d'une valeur jsonb (« Masquer un passage » dans les réponses)
create or replace function public._coffre_remplacer_jsonb(j jsonb, p_de text, p_par text) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select case jsonb_typeof(j)
    when 'string' then to_jsonb(replace(j #>> '{}', p_de, p_par))
    when 'object' then (select coalesce(jsonb_object_agg(x.key, _coffre_remplacer_jsonb(x.value, p_de, p_par)), '{}'::jsonb) from jsonb_each(j) x)
    when 'array' then (select coalesce(jsonb_agg(_coffre_remplacer_jsonb(x.value, p_de, p_par) order by x.o), '[]'::jsonb) from jsonb_array_elements(j) with ordinality x(value, o))
    else j end;
$$;

-- Retire le montant d'une dot dans un texte déjà enregistré (rattrapage) : nombres d'au moins 3 chiffres, montants groupés
-- (« 1 500 »), monnaies et montants en lettres terminés par « mille / million ».
create or replace function public._coffre_retirer_montants(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select regexp_replace(regexp_replace(coalesce(t, ''),
    '[0-9]{1,3}(?:[  .][0-9]{3})+(?:\s*(?:€|euros?|eur|f ?cfa|cfa|xof|francs?|f)\M)?|[0-9]{3,}(?:\s*(?:€|euros?|eur|f ?cfa|cfa|xof|francs?|f)\M)?', '[montant retiré]', 'gi'),
    '\m(?:(?:un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|vingt|trente|quarante|cinquante|soixante|cent|cents)[ -]+)*(?:mille|millions?|milliards?)(?:\s*(?:€|euros?|f ?cfa|cfa|francs?|f)\M)?', '[montant retiré]', 'gi');
$$;

-- Un texte qui ne doit jamais sortir dans une notification (titre, corps).
create or replace function public._coffre_texte_risque(t text) returns boolean
language sql stable set search_path = public, pg_temp as $$
  -- (vérification 2, M3 ; vérification finale, I2) même repérage que le coffre (saut de ligne, invisibles, préfixes groupés,
  -- téléphones après « + ») : l'ancienne règle _numero_sensible prenait « +225 07 12 34 56 78 » pour un n° de sécurité sociale
  select t is not null and char_length(t) > 2 and (exists (select 1 from _coffre_reperer(t)) or _coffre_dot_montant(t));
$$;

-- Pièces refusées (demander une pièce, tâches) : casier judiciaire (interdit aux associations, même avec accord), mot de passe
-- ou code, religion, numéro / code de carte bancaire, et hors demande de santé les documents médicaux.
create or replace function public._coffre_piece_refusee(p_libelle text, p_sante boolean default false) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  with a as (
    select btrim(regexp_replace(replace(replace(replace(lower(translate(coalesce(p_libelle, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''), '.', ''),
           '[^a-z0-9]+', ' ', 'g')) as t
  ), b as (
    select regexp_replace(t, '\m([a-z]) (?=[a-z]\M)', '\1', 'g') as mots, replace(t, ' ', '') as colle from a
  )
  select colle ~ '(casier|motdepasse|codedacces|codeacces|codepin|codesecret|codeconfidentiel|cryptogramme|numerodecarte|cartebancaire|cartedecredit|cartebleue)'
      or mots ~ '\m(religions?|religieux|religieuses?|confessions?|cvv)\M'
      or (not coalesce(p_sante, false) and (
            colle ~ ('(medic|medecin|ordonnance|hospitalis|resultatsdanalyse|resultatdanalyse|analysesdesang|analysedesang|bilansanguin'
                  || '|arretdetravail|arretmaladie|avisdarret|carnetdesante)')
         or (colle ~ 'diagnostic' and colle !~ '(diagnosticsimmobiliers?|diagnosticimmobilier|diagnosticdeperformance|diagnosticsdeperformance|performanceenergetique|diagnostictechnique)')))
  from b;
$$;

-- Une pièce qui va d'office au coffre, d'après son libellé ou son nom de fichier.
create or replace function public._coffre_libelle_sensible(t text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  with a as (select lower(translate(coalesce(t, ''), 'ÀÂÄÁÉÈÊËÎÏÔÖÙÛÜÇàâäáéèêëîïôöùûüç', 'AAAAEEEEIIOOUUUCaaaaeeeeiioouuuc')) as s),
       b as (select regexp_replace(s, '[^a-z0-9]+', ' ', 'g') as mots, regexp_replace(s, '[^a-z0-9]+', '', 'g') as colle from a)
  select mots ~ '\m(ribs?|iban|nir|secu|vitale|cpam|ameli|caf|cni|passeport|sejour|recepisse|prefecture|impots?|imposition|bulletins?|salaires?|fiches? de paie|quittance|bail|naissance|mariage|deces|livret|identite|medical|ordonnance|sante|mutuelle|allocataire|retraite|pension)\M'
      or colle ~ '(identitebancaire|releve|securitesociale|cartevitale|titredesejour|cartedidentite|avisdimposition|attestation|justificatif|etatcivil|livretdefamille|hospitalis)'
  from b;
$$;

-- (vérification 2, E4) LA garde commune des textes libres écrits par l'équipe ou un partenaire (mot de l'avocate, compte rendu de
-- visite, tâches, motif « à refaire », libellé d'une pièce demandée, courrier extérieur, notes du deuil et du dossier) :
-- numéro de carte bancaire, montant de la dot, numéro de compte ou de sécurité sociale. Rend la raison du refus, ou null.
create or replace function public._coffre_garde_libre(t text) returns text
language sql stable set search_path = public, pg_temp as $$
  select case
    when t is null or char_length(t) < 3 then null
    when _coffre_carte(t) then 'un numéro de carte bancaire : la maison ne le note jamais. Retirez-le.'
    when _coffre_dot_montant(t) then 'le montant de la dot : il ne s’écrit pas dans l’application. Retirez-le.'
    when exists (select 1 from _coffre_reperer(t)) then 'un numéro de compte ou de sécurité sociale : ne le tapez pas ici, joignez plutôt la pièce (RIB, attestation) au coffre de la demande.'
  end;
$$;

-- Déclencheur posé sur chaque table de texte libre : les colonnes à garder sont passées en arguments. Quel que soit le chemin
-- (fonction, API), un texte refusé n'est pas enregistré. Ne repasse pas sur un texte inchangé (anciennes lignes).
create or replace function public._coffre_trg_texte_libre() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare col text; v text; motif text; nouveau jsonb := to_jsonb(new); ancien jsonb;
begin
  if coalesce(current_setting('dk.systeme', true), '') = '1' or coalesce(current_setting('dk.coffre_rattrapage', true), '') = '1' then return new; end if;
  if tg_op = 'UPDATE' then ancien := to_jsonb(old); end if;
  if tg_table_name = 'courrier_messages' and nouveau->>'sens' is distinct from 'sortant' then return new; end if;   -- courrier reçu : tel quel
  foreach col in array tg_argv loop
    -- une pièce DÉPOSÉE garde son nom de fichier ; seul le libellé d'une pièce DEMANDÉE (sans fichier) est gardé
    if tg_table_name = 'demande_pieces' and col = 'libelle' and nouveau->>'chemin' is not null then continue; end if;
    v := nouveau->>col;
    if v is null or (ancien is not null and v is not distinct from ancien->>col) then continue; end if;
    motif := _coffre_garde_libre(v);
    if motif is not null then
      raise exception using errcode = '42501', hint = 'dk_texte_interdit', message = 'Rien n’est enregistré : ce texte contient ' || motif;
    end if;
  end loop;
  return new;
end $$;

-- ---------------------------------------------------------------- 2. Tables du coffre
alter table public.demande_pieces add column if not exists confidentiel boolean not null default false;
alter table public.demande_pieces drop constraint if exists demande_pieces_nature_check;
alter table public.demande_pieces add constraint demande_pieces_nature_check
  check (nature = any (array['cv','lettre','identite','etat_civil','justificatif','photo','courrier','rib','secu','autre']));
comment on column public.demande_pieces.confidentiel is 'coffre_pieces : pièce du coffre (famille, référent et responsable du pôle ou à défaut son adjoint, ouverture journalisée).';

create table if not exists public.coffre_numeros (
  id          uuid primary key default gen_random_uuid(),
  demande_id  uuid not null references public.demandes(id) on delete cascade deferrable initially deferred,
  message_id  uuid references public.demande_messages(id) on delete cascade deferrable initially deferred,
  origine     text not null check (origine in ('demande','message','passage')),
  genre       text not null check (genre in ('iban','rib','nir','passage','sante')),
  valeur      text not null check (char_length(valeur) between 1 and 2000),
  apercu      text check (char_length(apercu) <= 120),
  ajoute_par  uuid references public.profils(id) on delete set null,
  cree_le     timestamptz not null default now()
);
create index if not exists coffre_numeros_demande_idx on public.coffre_numeros (demande_id);
alter table public.coffre_numeros enable row level security;   -- aucune règle : on ne la lit que par coffre_contenu / coffre_voir_numero
revoke all on table public.coffre_numeros from public, anon, authenticated;
comment on table public.coffre_numeros is 'coffre_pieces : numéros (IBAN, RIB, n° de sécurité sociale) et passages retirés d''un texte. Jamais indexés ni réutilisés ; effacés après la clôture (coffre_purger).';

create table if not exists public.coffre_journal (
  id          bigint generated always as identity primary key,
  demande_id  uuid not null references public.demandes(id) on delete cascade,
  piece_id    uuid,
  numero_id   uuid,
  acteur_id   uuid references public.profils(id) on delete set null,
  action      text not null check (action in ('ouverture','telechargement','affichage_numero','retrait','masquage','effacement_equipe','effacement_auto','envoi_organisme')),
  objet       text check (char_length(objet) <= 200),
  cree_le     timestamptz not null default now()
);
alter table public.coffre_journal drop constraint if exists coffre_journal_action_check;
alter table public.coffre_journal add constraint coffre_journal_action_check
  check (action in ('ouverture','telechargement','affichage_numero','retrait','masquage','effacement_equipe','effacement_auto','envoi_organisme'));
create index if not exists coffre_journal_demande_idx on public.coffre_journal (demande_id, cree_le desc);
create index if not exists coffre_journal_ticket_idx on public.coffre_journal (piece_id, acteur_id, cree_le desc);
alter table public.coffre_journal enable row level security;
revoke all on table public.coffre_journal from public, anon, authenticated;
comment on table public.coffre_journal is 'coffre_pieces : qui a ouvert, téléchargé, affiché, retiré ou effacé quoi dans le coffre. La famille le voit. Gardé 12 mois.';

create table if not exists public.engagements_confidentialite (
  profil_id  uuid not null references public.profils(id) on delete cascade,
  version    text not null,
  empreinte  text not null,
  signe_le   timestamptz not null default now(),
  primary key (profil_id, version)
);
alter table public.engagements_confidentialite enable row level security;
revoke all on table public.engagements_confidentialite from public, anon, authenticated;
comment on table public.engagements_confidentialite is 'coffre_pieces : engagement de confidentialité signé dans l''application (version + empreinte md5 du texte signé).';

create table if not exists public.coffre_fichiers_a_detruire (
  chemin   text primary key,
  raison   text not null,
  depuis   timestamptz not null default now()
);
alter table public.coffre_fichiers_a_detruire enable row level security;
revoke all on table public.coffre_fichiers_a_detruire from public, anon, authenticated;

-- (vérification M2) la date d'effacement part de la CLÔTURE, pas du dernier geste (updated_at bouge à chaque modification)
alter table public.demandes add column if not exists close_le timestamptz;
comment on column public.demandes.close_le is 'coffre_pieces : moment où la demande est passée à « résolue » ou « close » (null si rouverte). Départ du délai du coffre.';

-- (personas P35, P06) les PRÉCISIONS écrites par la famille suivent la règle des pièces du coffre : la famille, le référent et le
-- responsable du pôle, ou à défaut son adjoint (après l'engagement). Le reste du pôle voit l'objet, le motif, les réponses et la ligne « Pour me recontacter ».
create table if not exists public.demande_precisions (
  demande_id uuid primary key references public.demandes(id) on delete cascade deferrable initially deferred,
  texte      text not null check (char_length(texte) between 1 and 4000),
  maj_le     timestamptz not null default now()
);
alter table public.demande_precisions enable row level security;
revoke all on table public.demande_precisions from public, anon, authenticated;
grant select on table public.demande_precisions to authenticated;
comment on table public.demande_precisions is 'coffre_pieces : précisions écrites par la famille (demandes.description n''en garde qu''une mention). Famille, référent et responsable du pôle ou à défaut son adjoint (engagement signé).';

insert into public.reglages (cle, valeur, libelle)
select 'coffre_delai_jours', '30', 'Coffre des demandes : jours après la clôture avant l''effacement des pièces et numéros'
 where not exists (select 1 from public.reglages where cle = 'coffre_delai_jours');

-- ---------------------------------------------------------------- 3. Qui accède au coffre
create or replace function public._coffre_version() returns text language sql immutable set search_path = public, pg_temp as $$ select 'v1-2026-12-29'::text $$;

create or replace function public._coffre_texte_engagement() returns text
language sql immutable set search_path = public, pg_temp as $$
  select $t$Engagement de confidentialité — Diémé Kunda (version du 29 décembre 2026)

Je fais des démarches pour des familles de Diémé Kunda. Pour cela, je peux recevoir des pièces et des numéros confidentiels (pièce d'identité, acte d'état civil, RIB, attestation de sécurité sociale, titre de séjour, courrier, numéro de compte ou de sécurité sociale).

Je m'engage, pendant mon rôle et après :
1. à n'ouvrir une pièce ou un numéro du coffre que pour faire la démarche que la famille a demandée ;
2. à ne pas les copier, photographier, imprimer ni garder sur mon téléphone ou mon ordinateur, sauf le temps de les remettre à l'organisme concerné, puis à les effacer ;
3. à ne les donner à personne d'autre que l'organisme de la démarche, avec l'accord de la famille ;
4. à ne jamais me servir d'un numéro de sécurité sociale ou de compte pour autre chose que cette démarche, ni pour retrouver ou identifier quelqu'un ;
5. à prévenir tout de suite le président si une pièce part au mauvais endroit ou si je pense qu'un accès a eu lieu sans raison ;
6. je sais que chaque ouverture est enregistrée et que la famille voit qui a ouvert ses pièces, et quand.

Si je ne respecte pas cet engagement, l'association peut me retirer mon rôle (règlement intérieur). La loi punit aussi la divulgation de données personnelles (code pénal, article 226-22).$t$::text;
$$;

create or replace function public.a_signe_engagement() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (select 1 from engagements_confidentialite e
                                             where e.profil_id = auth.uid() and e.version = _coffre_version());
$$;

-- (décision du président, 29/12) la direction du coffre : le responsable du pôle, ou à défaut son adjoint. L'adjoint n'y entre
-- QUE si le pôle n'a pas de responsable en poste (aucun responsable, ou responsable suspendu, sorti, décédé ou effacé) ; dès qu'un
-- responsable est nommé (ou revient), l'adjoint perd l'accès. Le contrôle se fait à chaque appel : rien n'est gardé.
create or replace function public._coffre_responsable(p_pole text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and _profil_actif(auth.uid()) and exists (
    select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = p_pole
       and (m.fonction = 'responsable'
            or (m.fonction = 'adjoint'
                and not exists (select 1 from pole_membres r where r.pole_id = p_pole and r.fonction = 'responsable'
                                                               and _profil_actif(r.profil_id)))));
$$;

-- L'équipe du coffre : le référent de la demande et le responsable du pôle, ou à défaut son adjoint (pas les chargés, pas le
-- gouvernement).
create or replace function public._coffre_equipe(d uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid()
     and _profil_actif(auth.uid())
     and (_referent_en_poste(x.referent_id, x.pole_id, x.sante) or _coffre_responsable(x.pole_id)));
$$;

create or replace function public.coffre_acces(d uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select _est_famille_demande(d) or (_coffre_equipe(d) and a_signe_engagement());
$$;

-- Fichier de la rangée « pieces » : une pièce ordinaire comme avant (+ l'équipe qui lit la demande) ; une pièce du coffre :
-- la famille, ou l'équipe du coffre avec un ticket de moins de 2 minutes posé par coffre_ouvrir (qui écrit le journal).
create or replace function public._piece_fichier_lisible(p_nom text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- (vérification I4) un fichier du coffre ne se lit en direct que par la famille. L'équipe du coffre passe par la route serveur
  -- /api/coffre/fichier : coffre_ouvrir (journal) puis un lien signé de 60 s fait côté serveur (durée choisie par le serveur).
  select exists (select 1 from demande_pieces p where p.chemin = p_nom and (
      (not p.confidentiel and (voit_pieces(p.demande_id) or lit_echanges_demande(p.demande_id)))
   or (p.confidentiel and _est_famille_demande(p.demande_id))));
$$;

drop policy if exists r_demande_precisions on public.demande_precisions;
create policy r_demande_precisions on public.demande_precisions for select to authenticated
  using (coffre_acces(demande_id));   -- famille, ou référent / responsable du pôle (à défaut son adjoint) avec l'engagement signé

create or replace function public._coffre_mention_precisions() returns text language sql immutable set search_path = public, pg_temp as $$
  select '[Précisions réservées à la personne qui suit la demande et au responsable du pôle, ou à défaut à son adjoint]'::text $$;

-- ---------------------------------------------------------------- 4. Déclencheurs : pièces, demandes, messages, notifications
create or replace function public._coffre_trg_piece() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes;
begin
  select * into d from demandes where id = new.demande_id;
  new.confidentiel := coalesce(new.confidentiel, false)
    or new.nature in ('identite','etat_civil','justificatif','courrier','rib','secu','autre')
    or coalesce(d.sante, false)
    or _coffre_libelle_sensible(coalesce(new.libelle, '') || ' ' || coalesce(new.nom_fichier, ''))
    or exists (select 1 from demande_pieces x where x.demande_id = new.demande_id and x.nature = new.nature
                 and x.etat in ('demandee','a_refaire') and x.confidentiel);
  return new;
end $$;
drop trigger if exists demande_pieces_a_coffre on public.demande_pieces;
create trigger demande_pieces_a_coffre before insert on public.demande_pieces for each row execute function public._coffre_trg_piece();

create or replace function public._coffre_trg_demande() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare m record; r record; trouves jsonb := '[]'::jsonb; txt text; prec text; suffixe text;
        rattrapage boolean := coalesce(current_setting('dk.coffre_rattrapage', true), '') = '1';
begin
  if tg_op = 'UPDATE' and not rattrapage and new.objet is not distinct from old.objet and new.description is not distinct from old.description
     and new.reponses is not distinct from old.reponses then return new; end if;
  txt := _coffre_textes_jsonb(new.reponses);
  if not rattrapage then
    if _coffre_carte(new.objet) or _coffre_carte(new.description) or _coffre_carte(txt) then
      raise exception using errcode = '42501', hint = 'dk_demande_refusee',
        message = 'La demande n’est pas partie : elle contient un numéro de carte bancaire. La maison ne le demande jamais, ni ici, ni par message, ni au téléphone. Retirez-le, puis envoyez.';
    end if;
    if _coffre_dot_montant(new.objet) or _coffre_dot_montant(new.description) or _coffre_dot_montant(txt) then
      raise exception using errcode = '42501', hint = 'dk_demande_refusee',
        message = 'La demande n’est pas partie : la dot reste l’affaire des familles, son montant ne s’écrit pas dans l’application. Retirez le montant, puis envoyez.';
    end if;
  else
    -- rattrapage : un montant de dot déjà écrit est retiré (le reste du texte est gardé)
    if _coffre_dot_montant(new.description) then new.description := _coffre_retirer_montants(new.description); end if;
    if _coffre_dot_montant(new.objet) then new.objet := _coffre_retirer_montants(new.objet); end if;
  end if;
  select * into m from _coffre_masquer(new.description, rattrapage); new.description := m.texte; trouves := trouves || m.numeros;
  select * into m from _coffre_masquer(new.objet, rattrapage);       new.objet := m.texte;       trouves := trouves || m.numeros;
  if char_length(txt) >= 13 and txt ~ '[0-9]' then
    select * into r from _coffre_masquer_jsonb(new.reponses, rattrapage); new.reponses := r.valeur; trouves := trouves || r.numeros;
  end if;
  if jsonb_array_length(trouves) > 0 then
    insert into coffre_numeros (demande_id, origine, genre, valeur, apercu, ajoute_par)
    select new.id, 'demande', x->>'genre', x->>'valeur', x->>'apercu', auth.uid() from jsonb_array_elements(trouves) x;
  end if;
  -- précisions réservées : le texte va dans demande_precisions, la description garde une mention + « Pour me recontacter »
  -- (toute mention « [Précisions réservées… » est reconnue, y compris la formulation d'avant l'adjoint, et « [Précisions effacées… »)
  if tg_op = 'UPDATE' and new.description is null and old.description is not null then
    -- effacement de compte, ménage : les précisions et (vérification 3) les numéros du coffre partent tout de suite
    delete from demande_precisions where demande_id = new.id;
    if exists (select 1 from coffre_numeros c where c.demande_id = new.id) then
      insert into coffre_journal (demande_id, numero_id, action, objet)
        select new.id, c.id, 'effacement_auto', c.apercu from coffre_numeros c where c.demande_id = new.id;
      delete from coffre_numeros c where c.demande_id = new.id;
    end if;
  end if;
  if new.description is not null and new.description not like '[Précisions réservées%' and new.description not like '[Précisions effacées%' then
    prec := btrim(regexp_replace(new.description, '\s*— Pour me recontacter :.*$', ''));
    suffixe := substr(new.description, position('— Pour me recontacter :' in new.description));
    if position('— Pour me recontacter :' in new.description) = 0 then suffixe := ''; end if;
    if prec <> '' then
      insert into demande_precisions (demande_id, texte) values (new.id, left(prec, 4000))
      on conflict (demande_id) do update set texte = excluded.texte, maj_le = now();
      new.description := _coffre_mention_precisions() || case when suffixe <> '' then E'\n\n' || suffixe else '' end;
    elsif tg_op = 'UPDATE' then
      delete from demande_precisions where demande_id = new.id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists demandes_a0_coffre on public.demandes;
create trigger demandes_a0_coffre before insert or update of objet, description, reponses on public.demandes
  for each row execute function public._coffre_trg_demande();

-- (vérification 2, E2) Le texte d'une demande (objet, description = précisions, réponses) ne se modifie jamais en direct par
-- l'API (règle u_demandes : tout membre du pôle). Chemins permis, tous par des fonctions : « Modifier ma demande » (famille),
-- « Masquer un passage » (noté au journal du coffre), effacement de compte et ménage (système).
-- Fonction SANS security definer : current_user y est le rôle de la requête (authenticated / anon en direct par l'API,
-- le propriétaire quand c'est une fonction security definer qui écrit).
create or replace function public._coffre_trg_demande_garde() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.objet is distinct from old.objet or new.description is distinct from old.description or new.reponses is distinct from old.reponses) then
    raise exception using errcode = '42501', hint = 'dk_demande_refusee',
      message = 'Le texte d’une demande ne se modifie pas ici : la famille passe par « Modifier ma demande », l’équipe par « Masquer un passage » (noté au journal).';
  end if;
  return new;
end $$;
drop trigger if exists demandes_a00_coffre_garde on public.demandes;
create trigger demandes_a00_coffre_garde before update of objet, description, reponses on public.demandes
  for each row execute function public._coffre_trg_demande_garde();

-- (vérification 2, E2) close_le ne bouge qu'avec le statut : personne ne repousse l'effacement (ni l'API, ni une fonction),
-- sauf le rattrapage du lot et le système.
create or replace function public._coffre_trg_cloture() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.statut is not distinct from old.statut then
    if coalesce(current_setting('dk.coffre_rattrapage', true), '') <> '1' and coalesce(current_setting('dk.systeme', true), '') <> '1' then
      new.close_le := old.close_le;
    end if;
    return new;
  end if;
  -- (vérification 3, I3) passer de « résolue » à « close » (ou l'inverse) ne repousse pas l'effacement
  if tg_op = 'UPDATE' and old.statut in ('resolue','close') and new.statut in ('resolue','close') then
    new.close_le := coalesce(old.close_le, now());
    return new;
  end if;
  if new.statut in ('resolue','close') and (tg_op = 'INSERT' or old.statut is distinct from new.statut) then new.close_le := now();
  elsif new.statut not in ('resolue','close') then new.close_le := null;
  end if;
  return new;
end $$;
drop trigger if exists demandes_a1_coffre_cloture on public.demandes;
create trigger demandes_a1_coffre_cloture before insert or update on public.demandes for each row execute function public._coffre_trg_cloture();

-- (vérification 3) la purge et le rattrapage du coffre ne touchent pas updated_at (router_demande le remet à now()) : le ménage
-- des documents à 6 mois et du contenu à 2 ans en dépend. Passe après router_demande (« zzz_ » : dernier des déclencheurs avant).
create or replace function public._coffre_trg_horodatage() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('dk.coffre_horodatage', true), '') = '1' then new.updated_at := old.updated_at; end if;
  return new;
end $$;
drop trigger if exists zzz_coffre_horodatage on public.demandes;
create trigger zzz_coffre_horodatage before update on public.demandes for each row execute function public._coffre_trg_horodatage();

create or replace function public._coffre_trg_message() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare m record; r record; prev demande_messages; combo text; lp int; neuf_prev text;
        rattrapage boolean := coalesce(current_setting('dk.coffre_rattrapage', true), '') = '1';
begin
  if not rattrapage then
    if _coffre_carte(new.contenu) then
      raise exception using hint = 'dk_message_interdit',
        message = 'Le message n’est pas parti : il contient un numéro de carte bancaire. La maison ne le demande jamais. Retirez-le, puis envoyez.';
    end if;
    if _coffre_dot_montant(new.contenu) then
      raise exception using hint = 'dk_message_interdit',
        message = 'Le message n’est pas parti : la dot reste l’affaire des familles, son montant ne s’écrit pas dans l’application. Retirez le montant, puis envoyez.';
    end if;
  end if;
  select * into m from _coffre_masquer(new.contenu, rattrapage);
  if jsonb_array_length(m.numeros) > 0 then
    new.contenu := m.texte;
    insert into coffre_numeros (demande_id, message_id, origine, genre, valeur, apercu, ajoute_par)
    select new.demande_id, new.id, 'message', x->>'genre', x->>'valeur', x->>'apercu', auth.uid() from jsonb_array_elements(m.numeros) x;
  elsif m.texte is distinct from new.contenu then
    new.contenu := m.texte;
  end if;
  -- (vérification) un numéro coupé en deux messages de la même personne, à moins de 15 minutes : rangé au coffre lui aussi
  if not rattrapage and auth.uid() is not null and new.contenu ~ '^\s*[0-9A-Za-z]' then
    select * into prev from demande_messages x
     where x.demande_id = new.demande_id and x.auteur_id = auth.uid() and coalesce(x.interne, false) = coalesce(new.interne, false)
       and x.created_at > now() - interval '15 minutes'
     order by x.created_at desc, x.ctid desc limit 1;
    if prev.id is not null and prev.contenu ~ '[0-9A-Za-z]\s*$' then
      lp := char_length(prev.contenu);
      combo := prev.contenu || E'\n' || new.contenu;
      select * into r from _coffre_reperer(combo) x where x.debut <= lp and x.fin > lp + 1 order by x.debut limit 1;
      if r.genre = 'carte' then
        raise exception using hint = 'dk_message_interdit',
          message = 'Le message n’est pas parti : avec le message d’avant, il forme un numéro de carte bancaire. La maison ne le demande jamais. Retirez-le.';
      elsif r.genre is not null then
        neuf_prev := substr(prev.contenu, 1, r.debut - 1) || _coffre_etiquette(r.genre);
        new.contenu := btrim(substr(new.contenu, r.fin - lp));
        if new.contenu = '' then new.contenu := '(suite du numéro, rangée au coffre)'; end if;
        update demande_messages set contenu = neuf_prev where id = prev.id;
        update notifications set corps = left(neuf_prev, 140)
         where (cle like 'demande-msg:' || prev.id || '%' or cle = 'equipe-msg:' || prev.id) and corps is not null and corps not like 'Ouvrez %';
        insert into coffre_numeros (demande_id, message_id, origine, genre, valeur, apercu, ajoute_par)
        values (new.demande_id, prev.id, 'message', r.genre, r.valeur, _coffre_apercu(r.genre, r.valeur), auth.uid());
      end if;
    end if;
  end if;
  return new;
end $$;
-- « demande_messages_a_coffre » passe AVANT « demande_messages_auteur » et « demande_messages_garde » (ordre alphabétique)
drop trigger if exists demande_messages_a_coffre on public.demande_messages;
create trigger demande_messages_a_coffre before insert on public.demande_messages for each row execute function public._coffre_trg_message();

create or replace function public._coffre_trg_referent_prevenu() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; qui uuid := coalesce(new.auteur_id, auth.uid());
begin
  begin
    if coalesce(new.interne, false) or qui is null then return null; end if;
    select * into d from demandes where id = new.demande_id;
    if d.referent_id is null or qui = d.referent_id or qui = any(_famille_demande(d.id)) then return null; end if;
    perform _notifier_equipe(array[d.referent_id], d, 'demande.message_equipe',
      coalesce(d.numero || ' · ', '') || coalesce(_bo_prenom(qui), 'Un membre de l’équipe') || ' a écrit à la famille',
      case when d.sante then null else left(new.contenu, 140) end, 'equipe-msg:' || new.id, 1::smallint, coalesce(d.sante, false));
  exception when others then raise log '_coffre_trg_referent_prevenu : %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists zz_coffre_referent_prevenu on public.demande_messages;
create trigger zz_coffre_referent_prevenu after insert on public.demande_messages for each row execute function public._coffre_trg_referent_prevenu();

create or replace function public._coffre_trg_notification() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if _coffre_texte_risque(new.titre) then new.titre := 'Du nouveau dans votre espace'; end if;
  if _coffre_texte_risque(new.corps) then new.corps := 'Ouvrez l’application pour lire la suite.'; end if;
  return new;
end $$;
-- « a0_… » passe avant « aa_notif_trier » (qui peut regrouper des notifications)
drop trigger if exists a0_notif_coffre on public.notifications;
create trigger a0_notif_coffre before insert on public.notifications for each row execute function public._coffre_trg_notification();

-- ---------------------------------------------------------------- 5. Règles d'accès (lignes et fichiers)
drop policy if exists r_demande_pieces on public.demande_pieces;
create policy r_demande_pieces on public.demande_pieces for select
  using (case when confidentiel and chemin is not null then coffre_acces(demande_id)       -- un fichier du coffre
               else (voit_pieces(demande_id) or lit_echanges_demande(demande_id)) end);  -- pièce ordinaire, ou simple demande de pièce (sans fichier)
drop policy if exists i_demande_pieces on public.demande_pieces;
create policy i_demande_pieces on public.demande_pieces for insert
  with check (ajoute_par = auth.uid() and voit_pieces(demande_id) and etat = 'recue' and chemin is not null
              and (not confidentiel or coffre_acces(demande_id)));

drop policy if exists d_demande_pieces on public.demande_pieces;
create policy d_demande_pieces on public.demande_pieces for delete
  using (ajoute_par = auth.uid() and not (confidentiel and chemin is not null));

drop policy if exists pieces_lecture on storage.objects;
create policy pieces_lecture on storage.objects for select to authenticated using (bucket_id = 'pieces' and public._piece_fichier_lisible(name));

-- (vérification 2, E4) garde commune sur les textes libres de l'équipe et des partenaires
do $$
declare r record;
begin
  for r in select * from (values
      ('avocate_demandes',  'message_avocate',            'message_avocate'),
      ('rapports_suivi',    'fait, pas_fait, texte',      'fait,pas_fait,texte'),
      ('taches_internes',   'libelle, libelle_famille, note', 'libelle,libelle_famille,note'),
      ('demande_pieces',    'motif, libelle',             'motif,libelle'),
      ('courrier_messages', 'objet, corps',               'objet,corps'),
      ('deuil_trace',       'texte',                      'texte'),
      ('deuil_taches',      'titre',                      'titre'),
      ('notes_personne',    'texte',                      'texte')) v(tab, cols, args) loop
    if to_regclass('public.' || r.tab) is null then raise notice 'coffre_pieces : table % absente, garde non posée.', r.tab; continue; end if;
    execute format('drop trigger if exists a0_coffre_texte_libre on public.%I', r.tab);
    execute format('create trigger a0_coffre_texte_libre before insert or update of %s on public.%I for each row execute function public._coffre_trg_texte_libre(%s)',
                   r.cols, r.tab, (select string_agg(quote_literal(x), ', ') from unnest(string_to_array(r.args, ',')) x));
  end loop;
end $$;

-- ---------------------------------------------------------------- 6. Gardes de texte : les mots normaux passent
create or replace function public._demande_message_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) les numéros sont déjà rangés au coffre par demande_messages_a_coffre ; carte et dot refusées là-bas.
-- Ici : un numéro qui aurait échappé au coffre (jamais en clair dans le fil), et les questions qui ne se posent jamais.
begin
  if coalesce(current_setting('dk.systeme', true), '') = '1' then return new; end if;
  -- (vérification finale, I2) même repérage que le coffre ; en pratique déjà retiré par demande_messages_a_coffre
  if exists (select 1 from _coffre_reperer(new.contenu)) then
    raise exception using message = 'Ce message contient un numéro de compte, de carte ou de sécurité sociale. Retirez-le du message et joignez plutôt la pièce (elle ira au coffre de la demande).',
                          hint = 'dk_message_interdit';
  end if;
  if not coalesce(new.interne, false) and _coffre_question_interdite(new.contenu)
     and exists (select 1 from demandes d where d.id = new.demande_id and d.auteur_id is distinct from auth.uid())
     and lit_echanges_demande(new.demande_id) then
    raise exception using message = 'Cette question ne se pose jamais : mot de passe ou code, religion, nationalité. Reformulez sans la poser.',
                          hint = 'dk_message_interdit';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public._bo_trg_message_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) la dot : même règle que partout (_coffre_dot_montant : un MONTANT à côté du mot ; « pour la dot, appelez le
-- 06… » passe). Le refus du montant vaut aussi pour la famille et les notes internes (demande_messages_a_coffre).
begin
  if current_user <> 'authenticated' or coalesce(new.interne, false) then return new; end if;
  if not exists (select 1 from demandes d where d.id = new.demande_id and d.auteur_id is distinct from auth.uid()) then return new; end if;
  if not lit_echanges_demande(new.demande_id) then return new; end if;
  if new.contenu ~* '\[\s*à compléter\s*\]' then
    raise exception using message = 'Il reste un [à compléter] dans votre message.', hint = 'dk_texte_interdit';
  end if;
  if _coffre_dot_montant(new.contenu) then
    raise exception using message = 'La dot reste l''affaire des familles : son montant n''est jamais noté dans l''application.', hint = 'dk_texte_interdit';
  end if;
  if coalesce((select valeur from reglages where cle = 'bo_envoi_par_reponse'), 'non') = 'oui' then
    raise exception using message = 'Écrivez à la famille avec « Répondre » : le message part relu, avec le bon modèle.', hint = 'dk_envoi_par_reponse';
  end if;
  return new;
end $function$;

create or replace function public._bo_garde_texte(p text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) « carte Vitale », « RIB », « préfecture », « titre de séjour », « récépissé » ne sont plus refusés.
begin
  if p is null or btrim(p) = '' then return; end if;
  if _coffre_carte(p) then
    raise exception using message = 'Ce texte contient un numéro de carte bancaire. La maison ne le note jamais : retirez-le.', hint = 'dk_texte_interdit';
  end if;
  -- (vérification finale, I2) même repérage que le coffre (un téléphone, même étranger, passe)
  if exists (select 1 from _coffre_reperer(p)) then
    raise exception using message = 'Ce texte contient un numéro de compte ou de sécurité sociale : ne le recopiez pas ici. S''il vient de la famille, il est déjà dans le coffre de la demande ; sinon, joignez la pièce.', hint = 'dk_texte_interdit';
  end if;
  if _coffre_dot_montant(p) then
    raise exception using message = 'La dot reste l''affaire des familles : son montant n''est jamais noté dans l''application.', hint = 'dk_texte_interdit';
  end if;
  if _libelle_interdit(p) or _coffre_question_interdite(p) then
    raise exception using message = 'Cette phrase touche à un sujet qu''on ne note jamais (casier judiciaire, document médical, mot de passe ou code, religion, nationalité). Reformulez.', hint = 'dk_texte_interdit';
  end if;
end $function$;

create or replace function public._piece_interdite(p_libelle text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (coffre_pieces) RIB, sécurité sociale, titre de séjour… se demandent (ils vont au coffre) ; restent refusés : voir _coffre_piece_refusee
  select _coffre_piece_refusee(p_libelle, false);
$function$;

create or replace function public._libelle_interdit(t text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (coffre_pieces) restent refusés : casier judiciaire, documents médicaux. (Les diffusions aux membres gardent aussi
  -- _message_interdit, inchangé : RIB, sécurité sociale, titre de séjour… n'y passent toujours pas.)
  with a as (
    select btrim(regexp_replace(replace(replace(replace(lower(translate(coalesce(t, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''), '.', ''),
           '[^a-z0-9]+', ' ', 'g')) as s
  )
  select replace(s, ' ', '') ~ '(casier|ordonnance|certificatmedical|certificatsmedicaux|compterendumedical|comptesrendusmedicaux)' from a;
$function$;

create or replace function public.demander_piece(p_demande uuid, p_nature text, p_libelle text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (coffre_pieces) RIB et attestation de sécurité sociale se demandent ; la pièce ira au coffre.
declare d demandes; v uuid; lib text := nullif(left(btrim(coalesce(p_libelle, '')), 200), '');
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not traite_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if p_nature is null or p_nature not in ('cv','lettre','identite','etat_civil','justificatif','photo','courrier','rib','secu','autre') then
    raise exception 'Choisissez le type de pièce.'; end if;
  if lib is null then raise exception 'Précisez la pièce demandée (par exemple : « le dernier avis d’imposition »).'; end if;
  if _coffre_piece_refusee(lib, coalesce(d.sante, false)) then
    raise exception 'La maison ne demande jamais ce document : casier judiciaire, mot de passe ou code, religion, numéro de carte bancaire, ni (hors demande de santé) document médical.';
  end if;
  if (p_nature = 'identite' or _piece_identite(lib)) and not _demande_papiers(d.id) then
    raise exception 'Une pièce d’identité ne se demande que dans une démarche de papiers (guide « Papiers »).';
  end if;
  insert into demande_pieces (demande_id, nature, chemin, ajoute_par, etat, libelle)
  values (d.id, p_nature, null, auth.uid(), 'demandee', lib) returning id into v;
  perform notifier(_famille_demande(d.id), 'demande.piece_demandee',
    case when d.sante then 'Du nouveau sur votre demande' else 'Une pièce vous est demandée' end,
    case when d.sante then null else lib end,
    _url_famille_demande(d.id), 'piece:' || v || ':demandee', 1::smallint, coalesce(d.sante, false));
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.envoyer_reponse(p_demande uuid, p_texte text, p_modele text DEFAULT NULL::text, p_faire uuid[] DEFAULT '{}'::uuid[], p_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) entre 21 h et 8 h (hors deuil et urgence), le message relu attend 8 h dans reponses_differees (règle L3)
-- (demandes_defauts) gardes : verrou par demande ; refus si un message part déjà à 8 h (dk_deja_programme, détail = son id) ;
-- refus du même texte, même auteur, depuis moins de 10 minutes, programmé ou non (dk_doublon) ; « je vous envoie » sans objet joint
-- refusé (dk_promesse). « En même temps » : seules les tâches qui ont un objet sont jointes (demande_message_objets) et passent à « envoyé ».
-- p_id : l'identifiant choisi par l'appareil. S'il existe déjà (message parti ou programmé, même demande, même auteur), on le rend
-- sans rien refaire : un « Réessayer » après une coupure réseau n'envoie jamais un second message. Un identifiant pris ailleurs : refusé.
-- (coffre_pieces) la nuit, mêmes gardes que le jour (_bo_garde_texte) : « carte Vitale », « préfecture »… ne sont plus refusés.
declare d demandes; v uuid; part timestamptz; t text := btrim(coalesce(p_texte, '')); deja uuid; n_obj int;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if p_texte is null or char_length(t) < 10 then raise exception 'Le message est vide.'; end if;
  if char_length(p_texte) > 4000 then raise exception 'Le message est trop long.'; end if;
  if p_texte ~ '\[[^\]]*\]' then raise exception 'Il reste un [à compléter] dans votre message.'; end if;
  perform _bo_garde_texte(p_texte);
  -- deux envois simultanés (double clic, deux onglets) passent l'un après l'autre : le second voit le premier
  perform pg_advisory_xact_lock(hashtextextended('envoyer_reponse:' || p_demande::text, 0));
  if p_id is not null then
    if exists (select 1 from demande_messages m where m.id = p_id and m.demande_id = p_demande and m.auteur_id = auth.uid())
       or exists (select 1 from reponses_differees r where r.id = p_id and r.demande_id = p_demande and r.auteur_id = auth.uid()) then
      return p_id;                                                   -- déjà enregistré : « Réessayer » ne double rien
    end if;
    if exists (select 1 from demande_messages m where m.id = p_id) or exists (select 1 from reponses_differees r where r.id = p_id) then
      raise exception 'Identifiant de message déjà utilisé.';
    end if;
  end if;
  -- (vérif. indépendante) un message de fin (clôture) ou un deuil / une urgence n'est jamais bloqué par un message programmé :
  -- à 8 h, le message programmé d'une demande terminée est retenu et seul le message de fin part (envoyer_reponses_differees)
  select r.id into deja from reponses_differees r where r.demande_id = p_demande and r.envoye_le is null and r.annule_le is null order by r.cree_le limit 1;
  if deja is not null and coalesce(p_modele, '') not in ('bo:cloture','bo:sans-nouvelles','bo:hors-champ')
     and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    raise exception using message = 'Un message part déjà à 8 h pour cette demande. Modifiez-le dans « Messages », ou choisissez de ne pas l''envoyer, puis recommencez.',
                          hint = 'dk_deja_programme', detail = deja::text;
  end if;
  if exists (select 1 from demande_messages m where m.demande_id = p_demande and m.auteur_id = auth.uid() and not coalesce(m.interne, false)
               and md5(btrim(m.contenu)) = md5(t) and m.created_at > now() - interval '10 minutes')
     or exists (select 1 from reponses_differees r where r.demande_id = p_demande and r.auteur_id = auth.uid() and r.annule_le is null
               and md5(btrim(r.contenu)) = md5(t) and r.cree_le > now() - interval '10 minutes') then
    raise exception using message = 'Ce message vient déjà de partir : il n''est pas envoyé une seconde fois.', hint = 'dk_doublon';
  end if;
  select count(*) into n_obj from accompagnement a where a.id = any(coalesce(p_faire, '{}')) and a.demande_id = p_demande and a.etat = 'a_faire'
     and a.type in ('expliquer','orienter') and _bo_objet_tache(a) is not null;
  if n_obj = 0 and _bo_promet_objet(t) then
    raise exception using message = 'Vous écrivez « je vous envoie », mais rien n''est joint. Cochez le document à joindre, ou retirez la phrase.', hint = 'dk_promesse';
  end if;
  if _bo_nuit(now()) and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    -- les mêmes gardes que le message, tout de suite (rien ne doit être refusé à 8 h, quand personne ne relit)
    if _coffre_question_interdite(p_texte) then
      raise exception using message = 'Cette question ne se pose jamais : mot de passe ou code, religion, nationalité. Reformulez sans la poser.', hint = 'dk_message_interdit';
    end if;
    part := _bo2_huit_heures(now());
    insert into reponses_differees (id, demande_id, contenu, modele, faire, auteur_id, part_le)
    values (coalesce(p_id, gen_random_uuid()), p_demande, t, p_modele, coalesce(p_faire, '{}'), auth.uid(), part) returning id into v;
    perform _bo_joindre_objets(p_demande, null, v, p_faire);          -- l'objet attend avec le message ; la tâche passe à « envoyé » à 8 h
    perform _bo_noter(p_demande, 'message_envoye', 'differe:' || v, 'Message relu : il part à 8 h', false, v);
    return v;
  end if;
  insert into demande_messages (id, demande_id, contenu, interne) values (coalesce(p_id, gen_random_uuid()), p_demande, t, false) returning id into v;
  perform _bo_premiere_reponse(p_demande);
  perform _bo_joindre_objets(p_demande, v, null, p_faire);
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.modifier_reponse_differee(p_id uuid, p_texte text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- demandes_defauts : le message relu la nuit se corrige jusqu'à 8 h (son auteur, ou la direction du pôle). Mêmes gardes que l'envoi.
-- (coffre_pieces) mêmes gardes que le jour : « carte Vitale », « préfecture »… ne sont plus refusés.
declare r reponses_differees; d demandes; t text := btrim(coalesce(p_texte, ''));
begin
  select * into r from reponses_differees where id = p_id for update;
  if r.id is null then raise exception 'Message introuvable.'; end if;
  select * into d from demandes where id = r.demande_id;
  if not (r.auteur_id = auth.uid() or dirige_le_pole(d.pole_id)) then raise exception 'Message introuvable.'; end if;
  if r.envoye_le is not null then raise exception 'Ce message est déjà parti.'; end if;
  if r.annule_le is not null then raise exception 'Ce message ne partira pas : il a été retenu.'; end if;
  if char_length(t) < 10 then raise exception 'Le message est vide.'; end if;
  if char_length(t) > 4000 then raise exception 'Le message est trop long.'; end if;
  if t ~ '\[[^\]]*\]' then raise exception 'Il reste un [à compléter] dans votre message.'; end if;
  perform _bo_garde_texte(t);
  if _coffre_question_interdite(t) then
    raise exception using message = 'Cette question ne se pose jamais : mot de passe ou code, religion, nationalité. Reformulez sans la poser.', hint = 'dk_message_interdit';
  end if;
  if _bo_promet_objet(t) and not exists (select 1 from demande_message_objets o where o.differee_id = r.id) then
    raise exception using message = 'Vous écrivez « je vous envoie », mais rien n''est joint à ce message. Retirez la phrase, ou ne l''envoyez pas et refaites-le en cochant le document.', hint = 'dk_promesse';
  end if;
  if t is distinct from r.contenu then
    update reponses_differees set contenu = t where id = p_id;
    perform _bo_noter(d.id, 'message_envoye', 'differe-modifie:' || p_id || ':' || left(md5(t), 12), 'Message programmé modifié : il part à 8 h', false, p_id);
  end if;
  return p_id;
end $function$;

-- ---------------------------------------------------------------- 7. Ce que voient la famille et l'équipe
create or replace function public.engagement_confidentialite()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('version', _coffre_version(), 'texte', _coffre_texte_engagement(),
    'signe_le', (select e.signe_le from engagements_confidentialite e where e.profil_id = auth.uid() and e.version = _coffre_version()));
$$;

create or replace function public.signer_engagement_confidentialite(p_version text)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare le timestamptz;
begin
  if auth.uid() is null or not est_equipe_bo() or not _profil_actif(auth.uid()) then
    raise exception 'L’engagement de confidentialité est signé par les personnes qui suivent des demandes.';
  end if;
  if p_version is distinct from _coffre_version() then
    raise exception 'Le texte de l’engagement a changé : relisez la nouvelle version, puis signez.' using hint = 'dk_coffre_version';
  end if;
  insert into engagements_confidentialite (profil_id, version, empreinte) values (auth.uid(), _coffre_version(), md5(_coffre_texte_engagement()))
  on conflict (profil_id, version) do nothing;
  select e.signe_le into le from engagements_confidentialite e where e.profil_id = auth.uid() and e.version = _coffre_version();
  return le;
end $$;

create or replace function public._coffre_fin_prevue(d demandes) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select case when d.statut in ('resolue','close')
    then coalesce(d.close_le, d.updated_at) + make_interval(days => least(greatest(coalesce(nullif((select r.valeur from reglages r where r.cle = 'coffre_delai_jours'), '')::int, 30), 0), 365)) end;
$$;

create or replace function public.coffre_contenu(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; famille boolean; equipe boolean; signe boolean; lit boolean; acces text; res jsonb;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  famille := _est_famille_demande(d.id);
  equipe := not famille and _coffre_equipe(d.id);
  signe := equipe and a_signe_engagement();
  lit := famille or equipe or lit_echanges_demande(d.id);
  if not lit then raise exception 'Demande introuvable.'; end if;
  acces := case when famille then 'famille' when signe then 'equipe' when equipe then 'engagement' else 'aucun' end;
  res := jsonb_build_object(
    'acces', acces,
    'delai_jours', least(greatest(coalesce(nullif((select r.valeur from reglages r where r.cle = 'coffre_delai_jours'), '')::int, 30), 0), 365),
    'efface_le', _coffre_fin_prevue(d),
    'nb_pieces', (select count(*) from demande_pieces x where x.demande_id = d.id and x.confidentiel and x.chemin is not null),
    'nb_numeros', (select count(*) from coffre_numeros c where c.demande_id = d.id),
    'referent', (select nom_affiche(d.referent_id) where d.referent_id is not null));
  if acces = 'engagement' then
    res := res || jsonb_build_object('engagement', engagement_confidentialite());
  end if;
  if acces in ('famille','equipe') then
    res := res || jsonb_build_object(
      'numeros', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'genre', c.genre, 'apercu', c.apercu, 'origine', c.origine,
                     'le', c.cree_le, 'de_moi', c.ajoute_par = auth.uid()) order by c.cree_le), '[]'::jsonb)
                    from coffre_numeros c where c.demande_id = d.id),
      'journal', (select coalesce(jsonb_agg(jsonb_build_object('le', j.cree_le, 'action', j.action, 'objet', j.objet,
                     'qui', case when j.acteur_id is null then 'Effacement automatique'
                                 when j.acteur_id = auth.uid() then 'Vous'
                                 else coalesce(_bo_prenom(j.acteur_id), 'Un membre de l’équipe') end,
                     'role', case when j.acteur_id is null then null
                                  when j.acteur_id = d.referent_id then 'suit la demande'
                                  when j.acteur_id = any(_famille_demande(d.id)) then 'famille'
                                  when exists (select 1 from pole_membres m where m.profil_id = j.acteur_id and m.pole_id = d.pole_id and m.fonction = 'responsable') then 'responsable du pôle'
                                  when exists (select 1 from pole_membres m where m.profil_id = j.acteur_id and m.pole_id = d.pole_id and m.fonction = 'adjoint') then 'adjoint du pôle'
                                  else 'équipe' end) order by j.cree_le desc), '[]'::jsonb)
                    from (select * from coffre_journal j0 where j0.demande_id = d.id order by j0.cree_le desc limit 100) j));
  end if;
  return res;
end $$;

-- Ouvrir / télécharger une pièce du coffre : journal + ticket de 2 minutes, puis le lien signé (60 s) se demande au stockage.
-- (vérification 2, M8) p_noter = false : contrôle seul (la route /api/coffre/fichier contrôle, signe le lien, puis rappelle avec
-- p_noter = true : le journal n'est écrit que si le lien a pu être fait). Sans le lien signé par le serveur, le chemin seul ne
-- donne rien (le stockage ne laisse lire un fichier du coffre qu'à la famille).
drop function if exists public.coffre_ouvrir(uuid, boolean);
create or replace function public.coffre_ouvrir(p_piece uuid, p_telecharger boolean default false, p_noter boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare x demande_pieces;
begin
  select * into x from demande_pieces where id = p_piece;
  if x.id is null then raise exception 'Pièce introuvable.'; end if;
  if x.chemin is null or x.fichier_efface_le is not null then raise exception 'Ce fichier a été effacé.'; end if;
  if not x.confidentiel then
    if not (voit_pieces(x.demande_id) or lit_echanges_demande(x.demande_id)) then raise exception 'Pièce introuvable.'; end if;
  elsif not _est_famille_demande(x.demande_id) then
    if not (_coffre_equipe(x.demande_id) or lit_echanges_demande(x.demande_id)) then raise exception 'Pièce introuvable.'; end if;  -- hors de l'équipe : rien n'est dit
    if not _coffre_equipe(x.demande_id) then
      raise exception 'Cette pièce est dans le coffre : seuls la personne qui suit la demande et le responsable du pôle, ou à défaut son adjoint, l’ouvrent.' using hint = 'dk_coffre_refuse';
    end if;
    if not a_signe_engagement() then
      raise exception 'Signez d’abord l’engagement de confidentialité (panneau « Coffre » de la demande).' using hint = 'dk_coffre_engagement';
    end if;
    if coalesce(p_noter, true) then
      insert into coffre_journal (demande_id, piece_id, acteur_id, action, objet)
      values (x.demande_id, x.id, auth.uid(), case when p_telecharger then 'telechargement' else 'ouverture' end,
              left(coalesce(x.libelle, x.nom_fichier, 'Pièce'), 200));
    end if;
  end if;
  return jsonb_build_object('chemin', x.chemin, 'nom_fichier', x.nom_fichier, 'type_mime', x.type_mime);
end $$;

create or replace function public.coffre_voir_numero(p_id uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare c coffre_numeros;
begin
  select * into c from coffre_numeros where id = p_id;
  if c.id is null then raise exception 'Ce numéro n’est plus dans le coffre.'; end if;
  if _est_famille_demande(c.demande_id) then return c.valeur; end if;
  if not (_coffre_equipe(c.demande_id) or lit_echanges_demande(c.demande_id)) then raise exception 'Ce numéro n’est plus dans le coffre.'; end if;
  if not _coffre_equipe(c.demande_id) then
    raise exception 'Réservé à la personne qui suit la demande et au responsable du pôle, ou à défaut à son adjoint.' using hint = 'dk_coffre_refuse';
  end if;
  if not a_signe_engagement() then
    raise exception 'Signez d’abord l’engagement de confidentialité.' using hint = 'dk_coffre_engagement';
  end if;
  insert into coffre_journal (demande_id, numero_id, acteur_id, action, objet) values (c.demande_id, c.id, auth.uid(), 'affichage_numero', c.apercu);
  return c.valeur;
end $$;

-- Retirer (famille) / effacer maintenant (équipe du coffre, après la démarche) une pièce du coffre ou un numéro.
create or replace function public.coffre_retirer(p_piece uuid default null, p_numero uuid default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x demande_pieces; c coffre_numeros; d demandes; fam boolean; dem uuid;
begin
  if (p_piece is null) = (p_numero is null) then raise exception 'Choisissez une pièce ou un numéro.'; end if;
  if p_piece is not null then
    select * into x from demande_pieces where id = p_piece for update; dem := x.demande_id;
  else
    select * into c from coffre_numeros where id = p_numero for update; dem := c.demande_id;
  end if;
  if dem is null then raise exception 'Déjà retiré.'; end if;
  select * into d from demandes where id = dem;
  fam := _est_famille_demande(dem);
  if not fam then
    if not (_coffre_equipe(dem) and a_signe_engagement()) then
      raise exception 'Réservé à la famille, à la personne qui suit la demande et au responsable du pôle, ou à défaut à son adjoint.' using hint = 'dk_coffre_refuse';
    end if;
    if p_piece is not null and not x.confidentiel then raise exception 'Seule la personne qui a déposé cette pièce la retire.'; end if;
  elsif p_piece is not null and (x.chemin is null or not (x.ajoute_par is null or x.ajoute_par = any(_famille_demande(dem)))) then
    raise exception 'Vous pouvez retirer les pièces que votre famille a envoyées.';
  end if;
  if p_piece is not null then
    if x.chemin is not null and x.fichier_efface_le is null then
      insert into coffre_fichiers_a_detruire (chemin, raison) values (x.chemin, case when fam then 'retirée par la famille' else 'effacée par l’équipe' end)
      on conflict (chemin) do nothing;
    end if;
    delete from demande_pieces where id = x.id;
    insert into coffre_journal (demande_id, piece_id, acteur_id, action, objet)
    values (dem, x.id, auth.uid(), case when fam then 'retrait' else 'effacement_equipe' end, left(coalesce(x.libelle, x.nom_fichier, 'Pièce'), 200));
  else
    delete from coffre_numeros where id = c.id;
    insert into coffre_journal (demande_id, numero_id, acteur_id, action, objet)
    values (dem, c.id, auth.uid(), case when fam then 'retrait' else 'effacement_equipe' end, c.apercu);
  end if;
  if fam and d.referent_id is not null then
    perform _notifier_equipe(array[d.referent_id], d, 'demande.coffre_retrait',
      coalesce(d.numero || ' · ', '') || case when p_piece is not null then 'Une pièce a été retirée par la famille' else 'Un numéro a été retiré par la famille' end,
      null, 'coffre-retrait:' || coalesce(p_piece, p_numero), 1::smallint, coalesce(d.sante, false));
  end if;
end $$;

-- « Masquer ce passage » : un numéro ou un détail de santé écrit en clair. Équipe qui lit la demande, ou la famille pour son texte.
-- p_message null : la demande elle-même (objet, précisions, réponses). Les notifications de la demande sont corrigées.
create or replace function public.coffre_masquer_passage(p_demande uuid, p_message uuid, p_extrait text, p_genre text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; msg demande_messages; ex text := btrim(coalesce(p_extrait, '')); neuf text; repl text; prec text;
        fam boolean; equipe boolean; garder boolean; trouve boolean := false;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  if p_genre is null or p_genre not in ('numero','sante','autre') then raise exception 'Choisissez : un numéro, un détail de santé, ou autre chose.'; end if;
  if char_length(ex) < 3 or char_length(ex) > 2000 then raise exception 'Copiez le passage exact à masquer (au moins 3 caractères).'; end if;
  fam := _est_famille_demande(d.id);
  equipe := lit_echanges_demande(d.id) or _coffre_equipe(d.id);
  repl := case p_genre when 'sante' then '[détail de santé retiré]' when 'numero' then '[numéro protégé]' else '[passage masqué]' end;
  select texte into prec from demande_precisions where demande_id = d.id;
  if p_message is not null then
    select * into msg from demande_messages where id = p_message and demande_id = d.id for update;
    if msg.id is null then raise exception 'Message introuvable.'; end if;
    if not (equipe or (fam and msg.auteur_id = auth.uid())) then raise exception 'Vous pouvez masquer un passage de vos propres messages.'; end if;
    if coalesce(msg.interne, false) and not equipe then raise exception 'Message introuvable.'; end if;
    trouve := position(ex in msg.contenu) > 0;
  else
    if not (equipe or d.auteur_id = auth.uid()) then raise exception 'Vous pouvez masquer un passage de votre propre demande.'; end if;
    -- les précisions réservées ne se masquent que par qui peut les lire (famille, référent, responsable ou à défaut adjoint, avec engagement)
    if prec is not null and not (fam or (_coffre_equipe(d.id) and a_signe_engagement())) then prec := null; end if;
    trouve := position(ex in coalesce(d.objet, '')) > 0 or position(ex in coalesce(d.description, '')) > 0
           or position(ex in coalesce(prec, '')) > 0 or position(ex in _coffre_textes_jsonb(d.reponses)) > 0;
  end if;
  if not trouve then
    raise exception 'Ce passage n’a pas été trouvé tel quel. Copiez-le exactement (mêmes espaces, mêmes chiffres).' using hint = 'dk_passage_introuvable';
  end if;
  -- un détail de santé hors demande de santé n'est gardé nulle part (la santé reste au pôle Solidarité, avec accord)
  garder := not (p_genre = 'sante' and not coalesce(d.sante, false));
  if garder then
    insert into coffre_numeros (demande_id, message_id, origine, genre, valeur, apercu, ajoute_par)
    values (d.id, p_message, 'passage', case when p_genre = 'sante' then 'sante' else 'passage' end, ex,
            case when p_genre = 'sante' then 'Détail de santé' when p_genre = 'numero' then 'Numéro masqué' else 'Passage masqué' end, auth.uid());
  end if;
  perform set_config('dk.systeme', '1', true);
  perform set_config('dk.coffre_rattrapage', '1', true);      -- pas de refus pendant la correction (le texte ne fait que perdre un passage)
  if p_message is not null then
    neuf := replace(msg.contenu, ex, repl);
    update demande_messages set contenu = neuf where id = p_message;
  else
    update demandes set objet = replace(objet, ex, repl), description = replace(description, ex, repl),
                        reponses = _coffre_remplacer_jsonb(reponses, ex, repl)
     where id = d.id;
    if prec is not null and position(ex in prec) > 0 then
      update demande_precisions set texte = replace(texte, ex, repl), maj_le = now() where demande_id = d.id;
    end if;
    select coalesce(objet, '') into neuf from demandes where id = d.id;
  end if;
  perform set_config('dk.coffre_rattrapage', '', true);
  perform set_config('dk.systeme', '', true);
  -- notifications déjà créées (dans l'application) : recalculées ou corrigées ; un e-mail ou un push déjà parti ne se rappelle pas
  if p_message is not null then
    update notifications set corps = left(neuf, 140)
     where (cle like 'demande-msg:' || p_message || '%' or cle like 'equipe-msg:' || p_message || '%') and corps is not null and corps not like 'Ouvrez %';
  else
    update notifications set corps = left(neuf, 140)
     where cle like 'demande:' || d.id || ':%' and corps is not null and corps not like 'Ouvrez %' and not coalesce(d.sante, false);
  end if;
  update notifications set corps = replace(corps, ex, repl), titre = replace(titre, ex, repl)
   where url like '%' || d.id::text || '%' and (position(ex in coalesce(corps, '')) > 0 or position(ex in titre) > 0);
  -- un titre coupé (« Note interne : <60 premiers caractères de l'objet> ») qui contient le début du passage
  update notifications set titre = left(titre, greatest(position(left(ex, 12) in titre) - 1, 0)) || repl
   where url like '%' || d.id::text || '%' and char_length(ex) >= 12 and position(left(ex, 12) in titre) > 0;
  insert into coffre_journal (demande_id, acteur_id, action, objet)
  values (d.id, auth.uid(), 'masquage', case when p_genre = 'sante' and not garder then 'Détail de santé retiré (non gardé)'
                                            when p_genre = 'sante' then 'Détail de santé masqué' when p_genre = 'numero' then 'Numéro masqué' else 'Passage masqué' end);
  return jsonb_build_object('texte', neuf, 'garde', garder);
end $$;

-- « Modifier ma demande » tant que personne ne l'a prise (ni référent, ni première réponse, ni message de l'équipe)
create or replace function public.modifier_ma_demande(p_demande uuid, p_objet text, p_description text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; o text := btrim(coalesce(p_objet, '')); ds text := nullif(btrim(coalesce(p_description, '')), '');
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or d.auteur_id is distinct from auth.uid() then raise exception 'Demande introuvable.'; end if;
  if d.statut <> 'nouvelle' or d.referent_id is not null or d.premiere_reponse_le is not null
     or exists (select 1 from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
                  and m.auteur_id is distinct from auth.uid() and m.auteur_id is not null) then
    raise exception 'Votre demande est déjà prise en charge : écrivez plutôt un message à la personne qui la suit.' using hint = 'dk_deja_prise';
  end if;
  if char_length(o) < 3 then raise exception 'Dites en quelques mots de quoi il s’agit.'; end if;
  if char_length(o) > 200 then o := left(o, 200); end if;
  if char_length(coalesce(ds, '')) > 4000 then raise exception 'Le texte est trop long.'; end if;
  perform set_config('dk.systeme', '1', true);
  update demandes set objet = o, description = ds where id = d.id;
  perform set_config('dk.systeme', '', true);
  select * into d from demandes where id = p_demande;
  -- l'aperçu de la notification « Nouvelle demande » suit le nouvel objet (jamais pour une demande de santé)
  update notifications set corps = left(d.objet, 140)
   where cle like 'demande:' || d.id || ':%' and not coalesce(d.sante, false) and corps is not null and corps not like 'Ouvrez %';
end $$;

-- ---------------------------------------------------------------- 7b. Noms des pièces du coffre : seulement pour qui peut les ouvrir
CREATE OR REPLACE FUNCTION public.courrier_de_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d demandes; c courrier_dossiers; exp jsonb;
begin
  if auth.uid() is null then raise exception 'Connexion nécessaire.'; end if;
  select * into d from demandes where id = p_demande;
  if d.id is null or not _courrier_peut(p_demande) then
    raise exception 'Le courrier extérieur de ce dossier est réservé au référent et à la direction du pôle.' using hint = 'dk_courrier_refuse';
  end if;
  c := _courrier_dossier(p_demande);
  exp := _courrier_expediteur(d.pole_id);
  return jsonb_build_object(
    'demande_id', d.id, 'numero', d.numero, 'pole_id', d.pole_id, 'sante', coalesce(d.sante, false),
    'ouverte', d.statut not in ('close'),
    'accord', _courrier_accord(p_demande),
    'accord_note', case when c.accord_le is not null then jsonb_build_object('le', c.accord_le, 'moyen', c.accord_moyen, 'par', nom_affiche(c.accord_par)) end,
    'adresse_dossier', _courrier_adresse_dossier(d.numero, c.jeton),
    'expediteur', exp,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'sens', m.sens, 'statut', m.statut, 'service_nom', m.service_nom, 'de_nom', m.de_nom, 'de_adresse', m.de_adresse,
        'a_adresses', to_jsonb(m.a_adresses), 'objet', m.objet, 'corps', m.corps, 'tri', m.tri, 'erreur', m.erreur,
        'le', coalesce(m.recu_le, m.envoye_le, m.cree_le), 'lu', m.lu_le is not null, 'transmis', m.transmis_le is not null,
        'par', nom_affiche(m.cree_par),
        'pieces', case when m.sens = 'entrant'
                       then (select coalesce(jsonb_agg(jsonb_build_object('chemin', p.chemin, 'nom', p.nom, 'taille', p.taille, 'type', p.type_mime) order by p.cree_le), '[]'::jsonb)
                               from courrier_pieces p where p.message_id = m.id)
                       else (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', coalesce(x.libelle, x.nom_fichier, 'Pièce'), 'taille', x.taille)), '[]'::jsonb)
                               from demande_pieces x where x.id = any(m.pieces) and (not x.confidentiel or coffre_acces(x.demande_id))) end
      ) order by coalesce(m.recu_le, m.envoye_le, m.cree_le)), '[]'::jsonb)
      from courrier_messages m where m.demande_id = p_demande and (m.sens = 'entrant' or m.statut <> 'brouillon' or m.cree_par = auth.uid())),
    'pieces_dossier', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', coalesce(x.libelle, x.nom_fichier, 'Pièce'),
        'fichier', x.nom_fichier, 'nature', x.nature, 'taille', x.taille, 'etat', x.etat) order by x.created_at), '[]'::jsonb)
      from demande_pieces x where x.demande_id = p_demande and x.chemin is not null and x.fichier_efface_le is null and x.etat in ('recue','acceptee')
        and (not x.confidentiel or coffre_acces(x.demande_id)))   -- (coffre_pieces) les pièces du coffre : seulement pour qui peut les ouvrir
  );
end $function$;

CREATE OR REPLACE FUNCTION public.prochaine_etape(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d demandes; v_cle text; dp demande_parcours;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  perform _initialiser_parcours(p_demande);
  select * into d from demandes where id = p_demande;
  select * into dp from demande_parcours where demande_id = p_demande;
  v_cle := dp.parcours_cle;
  return jsonb_build_object(
    'demande_id', d.id, 'numero', d.numero, 'statut', d.statut, 'urgente', coalesce(d.urgente, false), 'sante', coalesce(d.sante, false),
    'deuil', _est_deuil(d), 'motif', coalesce(d.motif, d.objet),
    'prenom_famille', (select nullif(initcap(split_part(btrim(coalesce(pr.prenom, '')), ' ', 1)), '') from profils pr where pr.id = d.auteur_id),
    'accord_annonce', _accord_annonce(d.id),
    'prefere_oral', exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id and not coalesce(m.interne, false)
                             and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)'),
    'referent_id', d.referent_id, 'guide_pieces', (select g.pieces from parcours p join guides g on g.cle = p.guide_cle where p.cle = v_cle),
    'peut_ajuster', dirige_le_pole(d.pole_id) or d.referent_id = auth.uid(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', nom_affiche(m.profil_id), 'fonction', m.fonction)
                        order by (m.profil_id = auth.uid()) desc, nom_affiche(m.profil_id)), '[]'::jsonb)
                 from pole_membres m where m.pole_id = d.pole_id and m.fonction <> 'jeune_releve'
                  and (not coalesce(d.sante, false) or m.fonction in ('responsable','adjoint') or m.profil_id = d.referent_id)),
    'parcours', (select jsonb_build_object('cle', p.cle, 'libelle', p.libelle, 'objectif', p.objectif, 'critere_cloture', p.critere_cloture,
                        'pieces_mode', p.pieces_mode, 'alerte', p.alerte, 'statut', p.statut, 'relu_le', p.relu_le) from parcours p where p.cle = v_cle),
    'etape_courante', dp.etape_ordre, 'attendu_de', dp.attendu_de, 'echeance_le', dp.echeance_le,
    'en_retard', dp.echeance_le < now(), 'relances', dp.relances, 'remontee_le', dp.remontee_le,
    'etapes', (select coalesce(jsonb_agg(jsonb_build_object('ordre', e.ordre, 'code', e.code, 'titre', e.titre_equipe, 'attendu_de', e.attendu_de,
                        'delai_heures', e.delai_heures, 'delai_urgent_heures', e.delai_urgent_heures, 'note', e.delai_note) order by e.ordre), '[]'::jsonb)
                 from parcours_etapes e where e.parcours_cle = v_cle),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('cle', a.cle, 'etape', a.etape_ordre, 'type', a.type, 'libelle', a.libelle,
                        'payload', a.payload, 'modele', a.modele_cle, 'actif', a.actif, 'statut', a.statut) order by a.etape_ordre, a.ordre), '[]'::jsonb)
                 from actions_types a where a.parcours_cle = v_cle and a.statut <> 'archive'),
    'reponses_preparees', reponses_preparees(p_demande),
    'services', services_disponibles(p_demande),
    'fiches', (select coalesce(jsonb_agg(jsonb_build_object('cle', f.cle, 'titre', f.titre, 'etapes', f.etapes, 'a_garder', f.a_garder,
                        'lien', f.lien_officiel, 'source', f.source_titre, 'source_date', f.source_date, 'consultee_le', f.consultee_le,
                        'prochaine_revue', f.prochaine_revue, 'actif', f.actif, 'statut', f.statut)), '[]'::jsonb)
                 from fiches_demarches f where f.cle in (select a.payload->>'fiche' from actions_types a where a.parcours_cle = v_cle and a.type = 'envoyer_fiche')),
    'taches_famille', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'type', t.type, 'libelle', t.libelle, 'detail', t.detail, 'lien', t.lien,
                        'faite_le', t.faite_le, 'action_cle', t.action_cle, 'piece_id', t.piece_id, 'reponse', t.reponse, 'cree_le', t.cree_le) order by t.ordre, t.cree_le), '[]'::jsonb)
                 from taches_famille t where t.demande_id = p_demande and t.annulee_le is null),
    'taches_internes', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'genre', t.genre, 'libelle', t.libelle, 'libelle_famille', t.libelle_famille,
                        'responsable_id', t.responsable_id, 'responsable', nom_affiche(t.responsable_id), 'note', t.note, 'fait_le', t.fait_le,
                        'echeance', t.echeance, 'en_retard', t.statut = 'a_faire' and t.echeance < now(), 'statut', t.statut, 'resultat', t.resultat) order by t.echeance), '[]'::jsonb)
                 from taches_internes t where t.demande_id = p_demande and t.statut <> 'annule'),
    'deja_tente', (select coalesce(jsonb_agg(jsonb_build_object('le', t.fait_le, 'genre', t.genre, 'service', s.nom, 'resultat', t.resultat) order by t.fait_le desc), '[]'::jsonb)
                 from taches_internes t join demandes x on x.id = t.demande_id left join services_exterieurs s on s.id = t.service_id
                where t.statut = 'fait' and x.beneficiaire_id is not distinct from d.beneficiaire_id
                  and (d.beneficiaire_id is not null or x.id = d.id)
                  and peut_repondre_demande(x.id)),
    'actions_deja_faites', (select coalesce(jsonb_agg(distinct t.action_cle), '[]'::jsonb) from taches_famille t
                 where t.demande_id = p_demande and t.action_cle is not null and t.annulee_le is null),
    'actions_en_attente', (select coalesce(jsonb_agg(distinct t.action_cle), '[]'::jsonb) from taches_famille t
                 where t.demande_id = p_demande and t.action_cle is not null and t.annulee_le is null and t.faite_le is null),
    'pieces', case when voit_pieces(p_demande) then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'libelle', x.libelle,
                        'nature', x.nature, 'etat', x.etat)), '[]'::jsonb) from demande_pieces x where x.demande_id = p_demande
                        and (not x.confidentiel or x.chemin is null or coffre_acces(x.demande_id))) end,   -- (coffre_pieces)
    'nb_pieces', (select count(*) from demande_pieces x where x.demande_id = p_demande),
    'questions_deja_repondues', (select coalesce(jsonb_agg(k), '[]'::jsonb)
                 from jsonb_object_keys(case when jsonb_typeof(d.reponses) = 'object' then d.reponses else '{}'::jsonb end) k));
end $function$;

CREATE OR REPLACE FUNCTION public._demande_json(d demandes, p_niveau text, p_avec_fil boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', d.id, 'numero', d.numero, 'niveau', p_niveau,
    'service', case when p_niveau = 'confidentiel' then 'Accompagnement confidentiel' else s.nom end,
    'pole_id', d.pole_id, 'pole', po.nom,
    'statut', d.statut, 'urgente', d.urgente, 'sante', coalesce(d.sante, false),
    'created_at', d.created_at, 'updated_at', d.updated_at,
    'personne_id', case when p_niveau <> 'confidentiel' then d.beneficiaire_id end,
    'en_retard', case when p_niveau in ('resume','supervision','complet') then _demande_en_retard(d.id) end,
    'referent_id', case when p_niveau in ('resume','supervision','complet') then d.referent_id end,
    'referent', case when p_niveau in ('resume','supervision','complet') and d.referent_id is not null then nom_affiche(d.referent_id) end,
    'objet', case when p_niveau in ('famille','resume','supervision','complet') then d.objet end,
    'motif', case when p_niveau in ('resume','supervision','complet') then d.motif end,
    'auteur', case when p_niveau in ('resume','supervision','complet') then nom_affiche(d.auteur_id) end,
    'par_un_proche', case when p_niveau <> 'confidentiel' then (d.pour_personne_id is not null
                       and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)) end,
    -- D1 : la description (texte écrit par la famille au pôle) n'est renvoyée qu'au niveau 'complet'
    'description', case when p_niveau = 'complet' then d.description end,
    'reponses', case when p_niveau = 'complet' then d.reponses end,
    'nb_messages', case when p_niveau in ('supervision','complet') then
        (select count(*) from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)) end,
    'dernier_echange', case when p_niveau in ('supervision','complet') then
        (select jsonb_build_object('le', m.created_at,
                                   'de', case when m.auteur_id = any(_famille_demande(d.id)) then 'famille' else 'equipe' end)
           from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
          order by m.created_at desc limit 1) end,
    'pieces', case when p_niveau = 'complet' and voit_pieces(d.id) then
        (select coalesce(jsonb_agg(jsonb_build_object('id', pc.id, 'nature', pc.nature, 'libelle', pc.libelle, 'etat', pc.etat,
                  'motif', pc.motif, 'nom_fichier', pc.nom_fichier, 'chemin', pc.chemin, 'le', pc.created_at) order by pc.created_at), '[]'::jsonb)
           from demande_pieces pc where pc.demande_id = d.id
             and (not pc.confidentiel or pc.chemin is null or coffre_acces(pc.demande_id))) end,   -- (coffre_pieces)
    'nb_pieces', case when p_niveau in ('supervision','complet') then
        (select count(*) from demande_pieces pc where pc.demande_id = d.id) end,
    'fil', case when p_niveau = 'complet' and p_avec_fil then
        (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'le', m.created_at, 'qui', m.auteur_nom, 'interne', coalesce(m.interne, false),
                  'de', case when m.auteur_id = any(_famille_demande(d.id)) then 'famille' when m.auteur_id is null then 'systeme' else 'equipe' end,
                  'texte', m.contenu) order by m.created_at), '[]'::jsonb)
           from demande_messages m where m.demande_id = d.id) end
  ))
  from (select 1) one
  left join services s on s.id = d.service_id
  left join poles po on po.id = d.pole_id;
$function$;

-- (vérification 2, E3) chronologie du deuil : « pièce protégée (coffre) » pour qui ne peut pas l'ouvrir
CREATE OR REPLACE FUNCTION public.deuil_chronologie(p_dossier uuid)
 RETURNS TABLE(le timestamp with time zone, genre text, texte text, qui text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) vérification 2, E3 : le nom d'une pièce du coffre ne s'affiche qu'à qui peut l'ouvrir
declare dem uuid;
begin
  if not _deuil_equipe(p_dossier) then raise exception 'Réservé à l’accompagnant et à la direction du pôle Solidarité.'; end if;
  select demande_id into dem from deuil_dossiers where id = p_dossier;
  return query select t.le, t.genre, t.texte, coalesce(nom_affiche(t.acteur_id), 'Système') from deuil_trace t where t.dossier_id = p_dossier;
  if to_regclass('public.demande_pieces') is not null then
    return query execute 'select p.created_at, ''papier''::text, ''Papier : '' || case when p.confidentiel and p.chemin is not null and not public.coffre_acces(p.demande_id) then ''pièce protégée (coffre)''
                                                               else coalesce(p.libelle, p.nom_fichier, p.nature, ''pièce'') end
                                   || case p.etat when ''demandee'' then '' (demandé)'' when ''recue'' then '' (reçu)'' when ''acceptee'' then '' (accepté)'' else '''' end, null::text
                            from public.demande_pieces p where p.demande_id = $1' using dem;
  end if;
  if to_regclass('public.courrier_messages') is not null then
    return query execute 'select coalesce(c.envoye_le, c.recu_le, c.cree_le), ''orientation''::text,
                                 case when c.sens = ''sortant'' then ''Courrier envoyé à '' else ''Courrier reçu de '' end || coalesce(c.service_nom, c.de_nom, ''un service'')
                                 || coalesce('' : '' || c.objet, ''''), null::text
                            from public.courrier_messages c where c.demande_id = $1' using dem;
  end if;
exception when undefined_column then return;      -- autre version des tables des papiers ou du courrier : la trace suffit
end $function$
;

-- (vérification 2, M2) droit d'accès : les précisions et les aperçus du coffre sont dans l'export « Mes données »
-- (vérification 3, I4) si adresse_postale.sql est déjà passé (sa mes_donnees fusionnée contient aussi le coffre), on la garde
do $do$
begin
  if position('adresses_postales' in pg_get_functiondef('public.mes_donnees()'::regprocedure)) > 0 then
    raise notice 'coffre_pieces : mes_donnees() porte déjà l''ajout d''adresse_postale.sql (version fusionnée) : gardée telle quelle.';
  else
    execute $mes$CREATE OR REPLACE FUNCTION public.mes_donnees()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) vérification 2, M2 : l'export rend aussi les précisions de la famille et les aperçus des numéros du coffre
declare moi uuid := auth.uid(); p profils; ma_fiche uuid; res jsonb; extra jsonb;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  select * into p from profils where id = moi;
  select id into ma_fiche from personnes where profil_id = moi limit 1;
  res := jsonb_build_object(
    'exporte_le', now(),
    'responsable', 'Diémé Kunda, organisation familiale (association loi 1901, RNA W952016533) — contactdiemekunda@gmail.com',
    'compte', (to_jsonb(p) - array['charte_signature','carte_jeton','saisie_aidee_par','foyer_parent_id'])
              || jsonb_build_object('charte_signee', p.charte_signee_le is not null,
                                    'compte_cree_par_un_proche', p.foyer_parent_id is not null,
                                    'fiche_saisie_avec_aide', p.saisie_aidee_par is not null),
    'consentements', jsonb_build_object('donnees', p.consentement_rgpd, 'repertoire', p.visible_annuaire, 'telephone_visible', p.telephone_visible,
                                        'photos', p.consentement_image, 'nouvelles_par_email', p.consentement_nouvelles,
                                        'partage_poles_depuis', p.consentement_poles_le),
    'personnes_que_je_gere', coalesce((select jsonb_agg(to_jsonb(x) - array['photo_path','notes'] order by x.created_at)
                                         from personnes x where (x.cree_par = moi or x.profil_id = moi) and not coalesce(x.efface, false)), '[]'::jsonb),
    'foyers', coalesce((select jsonb_agg(jsonb_build_object('foyer', fm.foyer_id, 'personne', fm.personne_id, 'role', fm.role))
                          from foyer_membres fm where fm.foyer_id in (select foyer_id from foyer_membres where personne_id = ma_fiche)), '[]'::jsonb),
    'demandes', coalesce((select jsonb_agg(jsonb_build_object(
                   'numero', d.numero, 'service', d.service_id, 'objet', d.objet, 'description', d.description, 'statut', d.statut,
                   'precisions', (select x.texte from demande_precisions x where x.demande_id = d.id),
                   'numeros_au_coffre', coalesce((select jsonb_agg(jsonb_build_object('apercu', c.apercu, 'le', c.cree_le) order by c.cree_le)
                                                    from coffre_numeros c where c.demande_id = d.id), '[]'::jsonb),
                   'deposee_le', d.created_at, 'mise_a_jour_le', d.updated_at,
                   'messages', coalesce((select jsonb_agg(jsonb_build_object('le', m.created_at, 'de_moi', m.auteur_id = moi, 'texte', m.contenu) order by m.created_at)
                                           from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)), '[]'::jsonb),
                   'documents_envoyes', coalesce((select jsonb_agg(jsonb_build_object('nom', pc.nom_fichier, 'le', pc.created_at, 'etat', pc.etat))
                                                    from demande_pieces pc where pc.demande_id = d.id and pc.chemin is not null and pc.fichier_efface_le is null), '[]'::jsonb))
                   order by d.created_at) from demandes d where d.auteur_id = moi), '[]'::jsonb),
    'notes_de_l_equipe', jsonb_build_object(
        'nombre', (select count(*) from notes_personne n where n.personne_id = ma_fiche)
                  + (select count(*) from rapports_suivi r where r.personne_id = ma_fiche),
        'explication', 'Les notes et rapports de suivi écrits par l’équipe vous sont communiqués sur demande (« Demander une copie complète »), après relecture par le secrétariat, pour protéger les autres personnes qui y sont citées.'),
    'inscriptions', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'date', e.debut, 'personnes', i.nb_personnes,
                                                                  'entree_pointee', i.pointe_le is not null, 'annulee_le', i.annulee_le) order by e.debut desc)
                                from inscriptions i join evenements e on e.id = i.evenement_id where i.profil_id = moi), '[]'::jsonb),
    'presences', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'seance', pr.seance, 'present', pr.present) order by pr.seance)
                             from presences pr join inscriptions i on i.id = pr.inscription_id join evenements e on e.id = pr.evenement_id
                            where i.profil_id = moi), '[]'::jsonb),
    'accompagnements', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'statut', a.statut))
                                   from accompagnements a join evenements e on e.id = a.evenement_id where a.profil_id = moi), '[]'::jsonb),
    'paiements', coalesce((select jsonb_agg(jsonb_build_object('recu', x.numero_recu, 'objet', x.objet, 'montant', x.montant, 'moyen', x.moyen,
                                                               'sens', x.sens, 'le', x.created_at) order by x.created_at desc)
                             from paiements x where x.profil_id = moi), '[]'::jsonb),
    'fonds_avenir', coalesce((select jsonb_agg(jsonb_build_object('numero', a.numero, 'statut', a.statut))
                                from dossiers_avenir a where a.profil_id = moi), '[]'::jsonb),
    'appareils_notifications', coalesce((select jsonb_agg(jsonb_build_object('appareil', a.appareil, 'depuis', a.created_at, 'dernier_envoi', a.dernier_envoi))
                                           from abonnements_push a where a.profil_id = moi), '[]'::jsonb),
    'notifications_gardees', (select count(*) from notifications n where n.profil_id = moi),
    'reglages_notifications', (select to_jsonb(r) - 'jeton_desabonnement' from reglages_notif r where r.profil_id = moi),
    -- Durées décidées par le président (D15, 27/12)
    'durees_de_conservation', jsonb_build_object(
       'compte', 'tant que vous êtes membre, puis anonymisé 3 ans après votre dernière connexion (nous vous prévenons 3 mois avant)',
       'demandes', 'visibles 2 ans après leur clôture, puis le contenu est effacé (seuls restent le service et les dates)',
       'documents_envoyes', 'effacés 6 mois après la clôture de la demande',
       'coffre_des_demandes', 'documents protégés, numéros et précisions effacés 30 jours après la fin de la demande ; journal des ouvertures gardé 12 mois',
       'inscriptions', 'téléphone, e-mail des visiteurs, contact d’urgence et remarque effacés 3 mois après l’activité',
       'notifications', 'effacées 90 jours après lecture, 1 an au plus',
       'paiements', 'reçus gardés 10 ans (obligation comptable)',
       'journal', 'aucune valeur personnelle ; journal technique 13 mois, journal du bureau 5 ans ; originaux mis à part 3 ans'));
  -- Compléments selon les lots appliqués (L4 cas limites, L9 gouvernance) : une seule fonction mes_donnees, la plus complète
  if to_regclass('public.demandes_suppression_compte') is not null then
    execute 'select to_jsonb(s) - ''traite_par'' from demandes_suppression_compte s where s.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('suppression_du_compte', extra);
  end if;
  if to_regclass('public.blocages') is not null then
    execute 'select count(*) from blocages b where b.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('membres_bloques', extra);
  end if;
  if to_regclass('public.demandes_rgpd') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(r) - ''traitee_par''), ''[]'') from demandes_rgpd r where r.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('demandes_sur_mes_donnees', extra);
  end if;
  if to_regclass('public.qualites_membre') is not null then
    execute 'select to_jsonb(q) from qualites_membre q where q.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('qualite', extra);
  end if;
  if to_regclass('public.ag_presences') is not null and to_regclass('public.assemblees') is not null then
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''assemblee'', a.titre, ''date'', a.date_ag)), ''[]'') from assemblees a
              where exists (select 1 from ag_presences x where x.assemblee_id = a.id and x.profil_id = $1)' into extra using moi;
    res := res || jsonb_build_object('assemblees', extra);
  end if;
  -- Intégration L2b : besoins déclarés et rendez-vous avec l'avocate (sans aucun détail d'affaire : il n'y en a pas en base)
  if to_regprocedure('public.mes_besoins()') is not null then
    execute 'select public.mes_besoins()' into extra;
    res := res || jsonb_build_object('besoins_declares', extra);
  end if;
  if to_regprocedure('public.mes_demandes_avocate()') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(x) - ''id''), ''[]'') from public.mes_demandes_avocate() x' into extra;
    res := res || jsonb_build_object('rendez_vous_avocate', extra);
  end if;
  return res;
exception when undefined_column or undefined_table then
  -- un lot postérieur a changé une table : on rend au moins l'essentiel plutôt qu'une erreur
  raise log 'mes_donnees : %', sqlerrm;
  return coalesce(res, jsonb_build_object('exporte_le', now(), 'compte', to_jsonb(p) - array['charte_signature','carte_jeton']));
end $function$
$mes$;
  end if;
end $do$;

-- (vérification 3, I2) prise de référent en direct : même règle que prendre_demande ; l'ancien référent est prévenu
CREATE OR REPLACE FUNCTION public._demandes_referent_controle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.referent_id is not distinct from old.referent_id then return new; end if;
  if auth.uid() is null or coalesce(current_setting('dk.systeme', true), '') = '1' then return new; end if;
  -- (presidence_prendre) la présidence peut se nommer elle-même référente d'une demande non confidentielle (prendre_demande)
  if new.referent_id is not null and not exists (select 1 from pole_membres m where m.profil_id = new.referent_id
                                                  and m.pole_id = new.pole_id and m.fonction <> 'jeune_releve')
     and not (new.referent_id = auth.uid() and not coalesce(new.sante, false) and est_presidence()) then
    raise exception 'Le référent doit être membre du pôle (responsable, adjoint ou chargé de mission).';
  end if;
  -- (coffre_pieces) vérification 3, I2 : se nommer soi-même référent suit la règle de prendre_demande : jamais quand une autre
  -- personne suit déjà la demande, jamais sur une demande terminée (sauf la direction du pôle). Être référent ouvre le coffre.
  if new.referent_id = auth.uid() and not dirige_le_pole(new.pole_id) then
    if old.referent_id is not null and old.referent_id <> auth.uid() then
      raise exception 'Cette demande est déjà suivie par %. Demandez à la direction du pôle de vous la confier.', coalesce(_bo_prenom(old.referent_id), 'quelqu''un')
        using hint = 'dk_referent_refuse';
    end if;
    if old.statut in ('resolue','close') then
      raise exception 'Cette demande est terminée.' using hint = 'dk_referent_refuse';
    end if;
  end if;
  if not (dirige_le_pole(new.pole_id)
          or (new.referent_id = auth.uid())
          or (new.referent_id is null and old.referent_id = auth.uid())
          -- (presidence_prendre) la présidence qui suit la demande la confie ensuite à un membre du pôle
          or (old.referent_id = auth.uid() and not coalesce(new.sante, false) and est_presidence())) then
    raise exception 'Seule la direction du pôle nomme un autre référent.';
  end if;
  -- (coffre_pieces) l'ancien référent est prévenu quand la demande est confiée à quelqu'un d'autre (il n'ouvre plus le coffre)
  if old.referent_id is not null and old.referent_id is distinct from auth.uid() and old.referent_id is distinct from new.referent_id then
    begin
      perform _notifier_equipe(array[old.referent_id], new, 'demande.referent_change',
        coalesce(new.numero || ' · ', '') || 'Demande confiée à ' || coalesce(_bo_prenom(new.referent_id), 'personne pour l’instant'),
        'Vous ne suivez plus cette demande.', 'referent-change:' || new.id || ':' || extract(epoch from now())::bigint, 1::smallint, coalesce(new.sante, false));
    exception when others then raise log '_demandes_referent_controle : %', sqlerrm;
    end;
  end if;
  return new;
end $function$
;

-- Courrier extérieur : une pièce du coffre part seulement par l'équipe du coffre (référent, responsable ou à défaut adjoint, engagement signé).
-- La route /api/courrier/envoyer lit ces pièces avec la clé de service APRÈS ce contrôle, puis note l'envoi (coffre_noter_envoi).
CREATE OR REPLACE FUNCTION public.courrier_a_envoyer(p_message uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) « coffre » : true pour une pièce du coffre (contrôle coffre_acces ici ; la route la lit avec la clé de service)
declare m courrier_messages; d demandes; c courrier_dossiers;
begin
  select * into m from courrier_messages where id = p_message and sens = 'sortant' and statut = 'a_envoyer' and cree_par = auth.uid();
  if m.id is null or not _courrier_peut(m.demande_id) then raise exception 'Rien à envoyer.' using hint = 'dk_courrier_refuse'; end if;
  select * into d from demandes where id = m.demande_id;
  if exists (select 1 from demande_pieces x where x.id = any(m.pieces) and x.demande_id = m.demande_id and x.confidentiel and x.chemin is not null)
     and not (_coffre_equipe(d.id) and a_signe_engagement()) then
    raise exception 'Une pièce du coffre est jointe : seuls la personne qui suit la demande et le responsable du pôle, ou à défaut son adjoint (engagement signé), l’envoient.' using hint = 'dk_courrier_refuse';
  end if;
  c := _courrier_dossier(d.id);
  return jsonb_build_object('id', m.id, 'expediteur', _courrier_expediteur(m.pole_id),
    'repondre_a', _courrier_adresse_dossier(d.numero, c.jeton), 'a', m.a_adresses[1], 'a_nom', m.service_nom,
    'objet', m.objet, 'texte', m.corps, 'numero', d.numero,
    'pieces', (select coalesce(jsonb_agg(jsonb_build_object('chemin', x.chemin, 'nom', coalesce(x.nom_fichier, x.libelle, 'piece'), 'type', x.type_mime,
                                                           'coffre', x.confidentiel)), '[]'::jsonb)
                 from demande_pieces x where x.id = any(m.pieces) and x.demande_id = m.demande_id and x.chemin is not null and x.fichier_efface_le is null));
end $function$;

-- Après un envoi réussi : chaque pièce du coffre jointe est notée au journal (« … envoyé à la CAF »), visible de la famille.
-- (vérification 2, M6) appelée seulement par le serveur (clé de service) après l'envoi réel : le message doit être « envoyé »,
-- et une même pièce n'est notée qu'une fois par envoi. L'auteur noté est la personne qui a préparé le courrier.
create or replace function public.coffre_noter_envoi(p_message uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages; n int;
begin
  select * into m from courrier_messages where id = p_message and sens = 'sortant' and statut = 'envoye';
  if m.id is null then raise exception 'Message introuvable ou pas encore envoyé.'; end if;
  insert into coffre_journal (demande_id, piece_id, acteur_id, action, objet)
  select m.demande_id, x.id, m.cree_par, 'envoi_organisme',
         left('« ' || coalesce(x.libelle, x.nom_fichier, 'Pièce') || ' » envoyé à ' || coalesce(m.service_nom, 'un organisme'), 200)
    from demande_pieces x where x.id = any(m.pieces) and x.demande_id = m.demande_id and x.confidentiel
     and not exists (select 1 from coffre_journal j where j.piece_id = x.id and j.action = 'envoi_organisme'
                       and j.acteur_id is not distinct from m.cree_par and j.cree_le >= coalesce(m.envoye_le, m.cree_le));
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- 8. Effacement (pg_cron) et ménage des fichiers
create or replace function public.coffre_purger()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n int := 0; m int; r record; prev text;
begin
  for r in select d.* from demandes d
            where d.statut in ('resolue','close') and _coffre_fin_prevue(d) <= now()
              and (exists (select 1 from coffre_numeros c where c.demande_id = d.id)
                   or exists (select 1 from demande_pieces p where p.demande_id = d.id and p.confidentiel)
                   or exists (select 1 from demande_precisions x where x.demande_id = d.id)) loop
    insert into coffre_journal (demande_id, piece_id, action, objet)
      select r.id, p.id, 'effacement_auto', left(coalesce(p.libelle, p.nom_fichier, 'Pièce'), 200)
        from demande_pieces p where p.demande_id = r.id and p.confidentiel;
    insert into coffre_journal (demande_id, numero_id, action, objet)
      select r.id, c.id, 'effacement_auto', c.apercu from coffre_numeros c where c.demande_id = r.id;
    insert into coffre_fichiers_a_detruire (chemin, raison)
      select p.chemin, 'demande close depuis le délai du coffre' from demande_pieces p
       where p.demande_id = r.id and p.confidentiel and p.chemin is not null and p.fichier_efface_le is null
    on conflict (chemin) do nothing;
    delete from demande_pieces p where p.demande_id = r.id and p.confidentiel;
    get diagnostics m = row_count; n := n + m;
    delete from coffre_numeros c where c.demande_id = r.id;
    get diagnostics m = row_count; n := n + m;
    -- (vérification 2, E5, décision du président) les PRÉCISIONS partent avec le reste ; la description garde une mention datée
    if exists (select 1 from demande_precisions x where x.demande_id = r.id) then
      insert into coffre_journal (demande_id, action, objet) values (r.id, 'effacement_auto', 'Précisions écrites par la famille');
      delete from demande_precisions x where x.demande_id = r.id;
      get diagnostics m = row_count; n := n + m;
      prev := current_setting('dk.systeme', true);
      perform set_config('dk.systeme', '1', true);   -- router_demande ne laisse changer la description qu'au système
      perform set_config('dk.coffre_horodatage', '1', true);
      update demandes set description = '[Précisions effacées le ' || to_char(now() at time zone 'Europe/Paris', 'DD/MM/YYYY')
                                        || ', ' || greatest(extract(day from now() - coalesce(r.close_le, r.updated_at))::int, 0) || ' jours après la fin de la demande]'
       where id = r.id;
      perform set_config('dk.systeme', coalesce(prev, ''), true);
      perform set_config('dk.coffre_horodatage', '', true);
    end if;
  end loop;
  delete from coffre_journal where cree_le < now() - interval '12 months';
  return n;
end $$;

CREATE OR REPLACE FUNCTION public.fichiers_a_effacer()
 RETURNS TABLE(bucket text, chemin text, raison text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (coffre_pieces) + les fichiers du coffre retirés, effacés ou arrivés au bout du délai (raison « coffre : … », toujours effacés)
  select 'pieces', f.chemin, 'coffre : ' || f.raison from coffre_fichiers_a_detruire f
  union all
  select 'pieces', pc.chemin, 'demande close depuis plus de 6 mois'
    from demande_pieces pc join demandes d on d.id = pc.demande_id
   where pc.chemin is not null and pc.fichier_efface_le is null and d.statut in ('resolue','close') and d.updated_at < now() - interval '6 months'
  union all
  select o.bucket_id, o.name, 'photo qui n’appartient plus à aucune fiche'
    from storage.objects o
   where o.bucket_id = 'photos' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from personnes p where p.photo_path = o.name or p.photo_path = 'photos/' || o.name)
  union all
  select o.bucket_id, o.name, 'document d’une demande supprimée'
    from storage.objects o
   where o.bucket_id = 'pieces' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from demande_pieces pc where pc.chemin = o.name)
     and not exists (select 1 from coffre_fichiers_a_detruire f where f.chemin = o.name)
  union all
  -- Intégration 2 (L13) : pièce reçue par courrier dont la ligne a été effacée (courrier_menage, message écarté,
  -- demande supprimée). Délai d'un jour : la route du webhook dépose le fichier avant d'enregistrer la ligne.
  select o.bucket_id, o.name, 'pièce de courrier effacée'
    from storage.objects o
   where o.bucket_id = 'courrier' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from courrier_pieces cp where cp.chemin = o.name)
  union all
  -- L14 : vocal ou pièce jointe d'un message retiré, modéré, ou dont l'auteur a effacé son compte (tout de suite)
  select o.bucket_id, o.name, 'pièce d’un message retiré ou d’un compte effacé'
    from storage.objects o
   where o.bucket_id in ('vocaux', 'pieces_messages')
     and exists (select 1 from messages m where (m.piece_chemin = o.name or m.piece_mini = o.name)
                   and (m.piece_retire_le is not null
                        or exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null)))
  union all
  -- L14 : envoi abandonné ou message supprimé (salon effacé, cascade) : plus aucun message ne pointe le fichier (1 h)
  select o.bucket_id, o.name, 'pièce sans message'
    from storage.objects o
   where o.bucket_id in ('vocaux', 'pieces_messages') and o.created_at < now() - interval '1 hour'
     and not exists (select 1 from messages m where m.piece_chemin = o.name or m.piece_mini = o.name);
$function$;

CREATE OR REPLACE FUNCTION public.fichiers_effaces(p_chemins text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) un fichier du coffre détruit sort de la liste coffre_fichiers_a_detruire
declare n int; n2 int; n3 int;
begin
  update demande_pieces set fichier_efface_le = now() where chemin = any(p_chemins) and fichier_efface_le is null;
  get diagnostics n = row_count;
  -- L14 : la pièce du message est partie (le message reste « retiré », sans fichier)
  update messages set piece_efface_le = now(), piece_retire_le = coalesce(piece_retire_le, now())
   where piece_chemin = any(p_chemins) and piece_efface_le is null;
  get diagnostics n2 = row_count;
  delete from coffre_fichiers_a_detruire where chemin = any(p_chemins);
  get diagnostics n3 = row_count;
  return n + n2 + n3;
end $function$;

-- ---------------------------------------------------------------- 9. Droits
do $$
declare f text;
begin
  foreach f in array array[
    'public._coffre_iban_longueur(text)','public._coffre_iban_ok(text)','public._coffre_rib_ok(text)','public._coffre_nir_ok(text)',
    'public._coffre_carte_ok(text)','public._coffre_reperer(text)','public._coffre_carte(text)','public._coffre_dot_montant(text)',
    'public._coffre_question_interdite(text)','public._coffre_etiquette(text)','public._coffre_apercu(text,text)',
    'public._coffre_masquer(text,boolean)','public._coffre_texte_risque(text)','public._coffre_piece_refusee(text,boolean)',
    'public._coffre_libelle_sensible(text)','public._coffre_version()','public._coffre_texte_engagement()',
    'public._coffre_responsable(text)','public._coffre_equipe(uuid)','public._coffre_fin_prevue(public.demandes)',
    'public._coffre_trg_piece()','public._coffre_trg_demande()','public._coffre_trg_message()','public._coffre_trg_notification()',
    'public.coffre_purger()','public._coffre_trg_cloture()','public._coffre_trg_referent_prevenu()','public._coffre_masquer_jsonb(jsonb,boolean)',
    'public._coffre_retirer_montants(text)','public._coffre_remplacer_jsonb(jsonb,text,text)','public._coffre_textes_jsonb(jsonb)',
    'public._coffre_mention_precisions()','public._coffre_garde_libre(text)','public._coffre_trg_texte_libre()',
    'public._coffre_trg_demande_garde()','public.coffre_noter_envoi(uuid)','public._coffre_trg_horodatage()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- utilisées dans les règles d'accès (lignes, fichiers) : le rôle authenticated doit pouvoir les appeler
  foreach f in array array['public.a_signe_engagement()','public.coffre_acces(uuid)','public._piece_fichier_lisible(text)',
    'public.engagement_confidentialite()','public.signer_engagement_confidentialite(text)','public.coffre_contenu(uuid)',
    'public.coffre_ouvrir(uuid,boolean,boolean)','public.coffre_voir_numero(uuid)','public.coffre_retirer(uuid,uuid)',
    'public.coffre_masquer_passage(uuid,uuid,text,text)','public.modifier_ma_demande(uuid,text,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- gardes appelées par des fonctions security invoker (_bo_garde_texte, _bo_trg_message_garde) : comme _numero_sensible
  foreach f in array array['public._coffre_reperer(text)','public._coffre_carte(text)','public._coffre_dot_montant(text)',
    'public._coffre_question_interdite(text)','public._coffre_carte_ok(text)','public._coffre_iban_ok(text)','public._coffre_rib_ok(text)',
    'public._coffre_nir_ok(text)','public._coffre_iban_longueur(text)','public._coffre_piece_refusee(text,boolean)'] loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'grant execute on function public.coffre_purger() to service_role';
  execute 'grant execute on function public.coffre_noter_envoi(uuid) to service_role';   -- (vérification 2, M6) le serveur seulement
end $$;

-- ---------------------------------------------------------------- 10. Rattrapage : ce qui est déjà écrit en clair
do $$
declare r record; m record; n_d int := 0; n_m int := 0; n_n int := 0; n_p int := 0;
begin
  perform set_config('dk.coffre_rattrapage', '1', true);
  perform set_config('dk.systeme', '1', true);
  -- pièces existantes : même règle que le déclencheur
  update demande_pieces p set confidentiel = true
   where not p.confidentiel and (p.nature not in ('cv','lettre','photo')
      or exists (select 1 from demandes d where d.id = p.demande_id and d.sante)
      or _coffre_libelle_sensible(coalesce(p.libelle, '') || ' ' || coalesce(p.nom_fichier, '')));
  get diagnostics n_p = row_count;
  -- mention des précisions : l'ancienne formulation (sans l'adjoint) prend la nouvelle
  update demandes set description = _coffre_mention_precisions() || substr(description, char_length('[Précisions réservées à la personne qui suit la demande et au responsable du pôle]') + 1)
   where description like '[Précisions réservées à la personne qui suit la demande et au responsable du pôle]%';
  perform set_config('dk.coffre_horodatage', '1', true);
  -- date de clôture des demandes déjà closes : (décision du coordinateur, 29/12) l'horloge des 30 jours démarre à la mise en
  -- ligne du lot, pas d'effacement massif le premier soir
  update demandes set close_le = now() where statut in ('resolue','close') and close_le is null;
  -- demandes : le déclencheur range les numéros (réponses comprises, à toute profondeur), retire un numéro de carte sans le
  -- garder, retire un montant de dot, et déplace les précisions dans demande_precisions
  for r in select id from demandes where _numero_sensible(coalesce(description, '') || ' ' || coalesce(objet, '') || ' ' || _coffre_textes_jsonb(reponses))
                                       or _coffre_carte(description) or _coffre_carte(objet) or _coffre_carte(_coffre_textes_jsonb(reponses))
                                       or _coffre_dot_montant(description) or _coffre_dot_montant(objet)
                                       or (description is not null and description not like '[Précisions réservées%' and description not like '[Précisions effacées%'
                                           and btrim(regexp_replace(description, '\s*— Pour me recontacter :.*$', '')) <> '') loop
    update demandes set description = description, objet = objet, reponses = reponses where id = r.id;
    n_d := n_d + 1;
  end loop;
  -- messages : numéros au coffre, numéro de carte retiré, montant de dot retiré (le reste du message est gardé)
  for r in select id, demande_id, contenu from demande_messages where _numero_sensible(contenu) or _coffre_carte(contenu) or _coffre_dot_montant(contenu) loop
    select * into m from _coffre_masquer(case when _coffre_dot_montant(r.contenu) then _coffre_retirer_montants(r.contenu) else r.contenu end, true);
    update demande_messages set contenu = m.texte where id = r.id;
    update notifications set corps = left(m.texte, 140) where cle like 'demande-msg:' || r.id || '%' and corps is not null and corps not like 'Ouvrez %';
    insert into coffre_numeros (demande_id, message_id, origine, genre, valeur, apercu)
    select r.demande_id, r.id, 'message', x->>'genre', x->>'valeur', x->>'apercu' from jsonb_array_elements(m.numeros) x;
    n_m := n_m + 1;
  end loop;
  -- notifications déjà créées
  update notifications set corps = 'Ouvrez l’application pour lire la suite.' where _coffre_texte_risque(corps);
  get diagnostics n_n = row_count;
  update notifications set titre = 'Du nouveau dans votre espace' where _coffre_texte_risque(titre);
  perform set_config('dk.systeme', '', true);
  perform set_config('dk.coffre_rattrapage', '', true);
  perform set_config('dk.coffre_horodatage', '', true);
  raise notice 'coffre_pieces : % pièce(s) passée(s) au coffre, % demande(s) et % message(s) nettoyés, % notification(s) corrigée(s)', n_p, n_d, n_m, n_n;
end $$;

-- ---------------------------------------------------------------- 11. Tâche de nuit (pg_cron, seulement s'il existe)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dk-coffre-purge';
    perform cron.schedule('dk-coffre-purge', '11 3 * * *', $c$select public.coffre_purger()$c$);
  else
    raise notice 'coffre_pieces : pg_cron absent, coffre_purger() à lancer à la main (select public.coffre_purger()).';
  end if;
end $$;

-- ---------------------------------------------------------------- 12. Contrôle final
do $$
begin
  if not exists (select 1 from _coffre_reperer('Mon IBAN FR76 3000 6000 0112 3456 7890 189, merci') x where x.genre = 'iban' and x.valeur = 'FR7630006000011234567890189') then
    raise exception 'coffre_pieces : IBAN non reconnu.'; end if;
  if not exists (select 1 from _coffre_reperer('sécu 1 85 05 78 006 084 91') x where x.genre = 'nir') then
    raise exception 'coffre_pieces : n° de sécurité sociale non reconnu.'; end if;
  if not _coffre_carte('carte 4111 1111 1111 1111') or _coffre_carte('appelez le 06 12 34 56 78') then
    raise exception 'coffre_pieces : carte bancaire mal reconnue.'; end if;
  if not _coffre_dot_montant('une dot de 1 500 euros') or _coffre_dot_montant('la dot sera remise en 2027') then
    raise exception 'coffre_pieces : montant de la dot mal reconnu.'; end if;
  if _coffre_piece_refusee('carte Vitale') or _coffre_piece_refusee('récépissé de déclaration de vol') or _coffre_piece_refusee('RIB')
     or not _coffre_piece_refusee('extrait de casier judiciaire') or _coffre_question_interdite('Apportez la carte Vitale à la préfecture') then
    raise exception 'coffre_pieces : gardes de texte mal réglées.'; end if;
  if not exists (select 1 from _coffre_reperer(E'FR76 3000 6000\n0112 3456 7890 189') x where x.genre = 'iban')
     or not _coffre_carte('6703 4444 4444 4449') or not _coffre_carte('4111/1111/1111/1111') or _coffre_carte('SIRET 732 829 320 00074') then
    raise exception 'coffre_pieces : séparateurs ou cartes mal reconnus.'; end if;
  if _coffre_dot_montant('Pour la dot on se voit chez nous, 93110 Rosny') or _coffre_dot_montant('Parlons de la dot, appelez-moi au 0612345678')
     or _coffre_dot_montant('Pour la dot, rendez-vous au 112 rue de Paris') or _coffre_dot_montant('Dossier DOS-2026-0013 : question sur la dot')
     or not _coffre_dot_montant('La dot est de cinq cent mille') or not _coffre_dot_montant('deux cent mille F pour la dot') then
    raise exception 'coffre_pieces : règle de la dot mal réglée.'; end if;
  -- (vérification 2, E1) carte suivie de la date d'expiration ou du cryptogramme, n° de sécurité sociale suivi d'un téléphone
  if not _coffre_carte('Ma carte 4111 1111 1111 1111 123') or not _coffre_carte('Carte 4111 1111 1111 1111 12/27')
     or not _coffre_carte('4970 1012 3456 7893 - 09/28 - 321') or not _coffre_carte('4111111111111111 123')
     or not exists (select 1 from _coffre_reperer('sécu 1 85 05 78 006 084 91 06 12 34 56 78') x where x.genre = 'nir' and x.valeur = '185057800608491')
     or exists (select 1 from _coffre_reperer('Tél 06 12 34 56 78 93110 Rosny')) then
    raise exception 'coffre_pieces : préfixes de carte ou de n° de sécurité sociale mal reconnus.'; end if;
  if _coffre_dot_montant('Pour la remise de la dot nous serons 150 personnes') or _coffre_dot_montant('Pour la dot, prenez le bus 351 arrêt Mairie')
     or _coffre_dot_montant('Pour la dot, venez à Rosny-sous-Bois (93110)') or not _coffre_dot_montant('la dot sera de 50k')
     or not _coffre_dot_montant('dot 300000FCFA') then
    raise exception 'coffre_pieces : règle de la dot (vérification 2) mal réglée.'; end if;
  if _coffre_garde_libre('Merci, la carte Vitale et le RIB sont bien reçus') is not null or _coffre_garde_libre('Carte 4111 1111 1111 1111') is null then
    raise exception 'coffre_pieces : garde commune des textes libres mal réglée.'; end if;
  if (select texte from _coffre_masquer('IBAN FR76 3000 6000 0112 3456 7890 189 ok')) <> 'IBAN [numéro de compte protégé] ok' then
    raise exception 'coffre_pieces : masquage incorrect.'; end if;
end $$;

commit;
