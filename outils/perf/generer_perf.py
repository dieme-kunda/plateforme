#!/usr/bin/env python3
# Génère /home/claude/plateforme-migrations/perf.sql et perf.retour_arriere.sql à partir de la base de référence (copie intacte).
import subprocess, re, hashlib, sys
REF = sys.argv[1] if len(sys.argv) > 1 else 'perf_ref'
assert REF.startswith('perf_') and REF != 'perf_charge', 'référence = une copie perf_*'
def q(sql):
    return subprocess.run(['psql', '-h', 'localhost', '-p', '5970', '-U', 'postgres', '-d', REF, '-AtX', '-F', '\x1f', '-R', '\x1e', '-c', sql],
                          check=True, capture_output=True, text=True).stdout.rstrip('\x1e\n').split('\x1e')
def md5(s): return hashlib.md5(s.encode()).hexdigest()
def dollar(s, tag='perf'):
    assert f'${tag}$' not in s
    return f'${tag}${s}${tag}$'

defs = {}
txt = open('/var/tmp/perf/nouvelles_defs.sql').read()
for bloc in txt.split('--@@ ')[1:]:
    nom, corps = bloc.split('\n', 1)
    defs[nom.strip()] = corps.strip().rstrip(';')

def originale(nom):
    r = q(f"select p.oid::regprocedure::text || chr(31) || md5(pg_get_functiondef(p.oid)) || chr(31) || pg_get_functiondef(p.oid) from pg_proc p where p.proname = '{nom}' and p.pronamespace = 'public'::regnamespace")
    assert len(r) == 1 and r[0], nom
    sig, h, d = r[0].split('\x1f', 2)
    if not d.endswith('\n'): d += '\n'
    assert md5(d) == h, nom
    return sig, d

# ma_journee : un seul appel à arrivees_recentes()
sig, d = originale('ma_journee')
assert d.count('arrivees_recentes()') == 2
n = d.replace("g jsonb; groupes jsonb := '[]';", "g jsonb; groupes jsonb := '[]'; arr jsonb;", 1)
n = n.replace("  return jsonb_build_object(\n    'prenom'", "  arr := arrivees_recentes();  -- (perf) calculées une fois (liste et nombre à saluer)\n  return jsonb_build_object(\n    'prenom'", 1)
n = n.replace("'arrivees_liste', arrivees_recentes(),", "'arrivees_liste', arr,", 1)
n = n.replace("jsonb_array_elements(arrivees_recentes()) x", "jsonb_array_elements(arr) x", 1)
assert n.count('arrivees_recentes()') == 1 and 'arr jsonb;' in n
defs['ma_journee'] = n

# liste_demandes : plus de recopie du jsonb à chaque ligne (coût quadratique) ; mêmes groupes, même ordre
sig, d = originale('liste_demandes')
old = "lignes := jsonb_set(lignes, array[g], coalesce(lignes->g, '[]') || ligne);"
assert d.count(old) == 1
n = d.replace(old, "acc := array_append(acc, jsonb_build_array(g, ligne));  -- (perf) regroupées une fois après la boucle", 1)
n = n.replace("n_retard int := 0;", "n_retard int := 0; acc jsonb[] := '{}';", 1)
anc = "  ordre := array['urgent'"
assert n.count(anc) == 1
n = n.replace(anc, "  select coalesce(jsonb_object_agg(z.g, z.l), '{}') into lignes\n    from (select e->>0 as g, jsonb_agg(e->1 order by o) as l from unnest(acc) with ordinality u(e, o) group by e->>0) z;\n" + anc, 1)
assert 'acc jsonb[]' in n
defs['liste_demandes'] = n

ordre = ['peut_lire_canal', 'mes_conversations', 'messages_non_lus', 'je_suis_la', 'poser_fuseau', 'mes_demandes_qui_agit',
         'arrivees_recentes', 'ma_journee', 'liste_demandes']
aller, retour = [], []
for nom in ordre:
    sig, d = originale(nom)
    h = md5(d)
    nouvelle = defs[nom]
    aller.append(f"""-- {nom}
do $g$ begin
  if md5(pg_get_functiondef('{sig}'::regprocedure)) = '{h}' then
    execute {dollar(nouvelle)};
    raise notice 'perf : % remplacée', '{nom}';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 {h[:8]})', '{nom}';
  end if;
end $g$;
""")
    retour.append(f"""-- {nom} : définition d'origine (md5 {h})
do $g$ begin
  execute {dollar(d)};
end $g$;
""")

# Règles RLS : les fonctions sans argument (est_gouvernement(), auth.uid()…) évaluées une fois par requête et non par ligne
fns = q("""select case when n.nspname = 'auth' then 'auth.' else '' end || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where p.pronargs = 0 and p.provolatile in ('s','i') and n.nspname in ('public','auth') and not p.proretset
              and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
              and not exists (select 1 from pg_type t where t.oid = p.prorettype and t.typcategory = 'A')""")
fns = sorted(set(f for f in fns if f), key=len, reverse=True)
motif = re.compile(r'(?<![A-Za-z0-9_.])(' + '|'.join(re.escape(f) for f in fns) + r')\(\)')
pols = q("""select c.relname || chr(31) || pol.polname || chr(31) || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || chr(31) || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')
              from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' order by 1""")
npol = 0
for ligne in pols:
    rel, pol, us, wc = ligne.split('\x1f')
    # règles déjà reprises par d'autres lots du 30/12 (ux_rapide : r_evenements gardée par md5 ; messagerie_v6 : règles de canaux)
    if (rel, pol) in {('evenements', 'r_evenements'), ('canaux', 'd_canaux'), ('canaux', 'i_canaux'), ('canaux', 'r_canaux_gouv'), ('canaux', 'u_canaux')}: continue
    def env(e): return motif.sub(lambda m: f'( SELECT {m.group(1)}())', e) if e else e
    us2, wc2 = env(us), env(wc)
    if us2 == us and wc2 == wc: continue
    npol += 1
    h = md5(us + '|' + wc)
    clauses = (f' USING ({us2})' if us else '') + (f' WITH CHECK ({wc2})' if wc else '')
    clauses_o = (f' USING ({us})' if us else '') + (f' WITH CHECK ({wc})' if wc else '')
    alt = f'ALTER POLICY {pol} ON public.{rel}{clauses}'
    alt_o = f'ALTER POLICY {pol} ON public.{rel}{clauses_o}'
    aller.append(f"""do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.{rel}'::regclass and polname = '{pol}') = '{h}' then execute {dollar(alt)};
  else raise notice 'perf : règle {rel}.{pol} IGNORÉE (garde md5 {h[:8]})'; end if;
end $g$;
""")
    retour.append(f"do $g$ begin execute {dollar(alt_o)}; end $g$;\n")

entete = f"""-- perf.sql — correctifs de vitesse (branche perf, 30/12/2026). Généré par /var/tmp/perf/generer_perf.py depuis une copie intacte
-- de bac_inst_integ_30_12 (= production + intégration du 30/12). Idempotent : chaque remplacement est gardé par le md5 de la
-- définition mesurée ; une définition différente est IGNORÉE (notice) sans rien casser. Retour arrière : perf.retour_arriere.sql.
-- Contenu :
--  1. Messagerie : mes_conversations / messages_non_lus (appelée chaque minute par chaque écran) trouvent les fils lisibles en une
--     requête au lieu de tester peut_lire_canal() sur tous les fils de la maison ; je_suis_la part de MES fils ;
--     peut_lire_canal teste l'appartenance avant est_gouvernement() (règle RLS de chaque message lu).
--  2. poser_fuseau : plus de lecture de pg_timezone_names quand le fuseau n'a pas changé (550 ms en moyenne en production).
--  3. Accueil : mes_demandes_qui_agit pré-filtrée par index ; arrivees_recentes limitée d'abord aux 14 jours ; ma_journee
--     ne la calcule plus deux fois ; liste_demandes ne recopie plus son résultat à chaque ligne (coût quadratique).
--  4. {npol} règles RLS : les fonctions sans argument (est_gouvernement(), gere_mots_joola(), auth.uid()…) sont évaluées une
--     fois par requête (« ( SELECT f()) », recommandation Supabase auth_rls_initplan) au lieu d'une fois par ligne. Même résultat
--     (fonctions STABLE sans argument : même valeur pour toutes les lignes d'une requête).
--  5. Index : arrivees(arrive_le).
begin;
"""
fin = """create index if not exists arrivees_arrive_le_idx on public.arrivees (arrive_le desc);
commit;
"""
open('/home/claude/plateforme-migrations/perf.sql', 'w').write(entete + '\n'.join(aller) + fin)
open('/home/claude/plateforme-migrations/perf.retour_arriere.sql', 'w').write(
    "-- Retour arrière de perf.sql : définitions et règles d'origine (copie intacte de bac_inst_integ_30_12), index retiré.\nbegin;\n"
    + '\n'.join(retour) + "drop index if exists public.arrivees_arrive_le_idx;\ncommit;\n")
print('fonctions', len(ordre), 'règles', npol)
