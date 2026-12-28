// La page publique « La maison en chiffres » (maquette 10), adresse /chiffres. Elle lit SEULEMENT maison_en_chiffres(),
// ouverte au visiteur : des agrégats figés le 1er de chaque mois (impact_mois), seuil de 5, heures à la dizaine, euros à la
// centaine, aucun nom, aucune ville. Un chiffre à null ne s'affiche pas. Sans la fonction en base : 404 (rien de public avant).
// Lecture mise en cache une heure côté serveur (les chiffres ne changent qu'une fois par mois).
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { unstable_cache } from 'next/cache';
import type { Metadata } from 'next';
import CadreSite from '@/components/site/CadreSite';
import { lecturePublique } from '@/lib/lecturePublique';
import { fonctionManquante } from '@/lib/parcours';
import type { MaisonEnChiffres } from '@/lib/bo/types';
import '../site.css';
import './chiffres.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'La maison en chiffres — Diémé Kunda',
  description: 'Ce que la famille Diémé Kunda fait ensemble : des familles orientées et accompagnées, des démarches abouties, des bénévoles qui donnent de leur temps.',
};

class ErreurBase extends Error { code?: string; constructor(m: string, c?: string) { super(m); this.code = c; } }

const lire = unstable_cache(async (): Promise<MaisonEnChiffres> => {
  const { data, error } = await lecturePublique().rpc('maison_en_chiffres');
  if (error) throw new ErreurBase(error.message, error.code);
  return data as MaisonEnChiffres;
}, ['maison-en-chiffres-1'], { revalidate: 3600 });

const n = (v: number) => v.toLocaleString('fr-FR');
const jour = (j: string) => new Date(`${j.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const mois = (j: string) => new Date(`${j.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function Rejoindre() {
  return (
    <section className="mc-rejoindre" aria-labelledby="mc-rejoindre">
      <div>
        <h2 id="mc-rejoindre">Faire partie de la maison</h2>
        <p>Chacun peut donner un peu de ce qu’il a : une heure, un savoir, une présence. Si chacun donne un peu, personne ne s’épuise.</p>
      </div>
      <div className="mc-boutons">
        <Link className="btn" href="/connexion?creer=1">Devenir membre</Link>
        <a className="btn contour" href="/#donner">Devenir bénévole</a>
        <a className="btn contour" href="mailto:contactdiemekunda@gmail.com?subject=Devenir%20partenaire%20de%20Di%C3%A9m%C3%A9%20Kunda">Devenir partenaire</a>
      </div>
    </section>
  );
}

const CE_QU_ON_FAIT: [string, string, string][] = [
  ['On oriente', 'Vers le bon service, avec la marche à suivre et ce qu’il faut apporter au guichet.', 'M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z M12 7.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z'],
  ['On accompagne', 'On fait le point avec la famille, étape par étape, jusqu’au bout. Les démarches, c’est elle qui les mène, mais plus jamais seule.', 'M7.5 3.5 10 8l-2 1.8a11 11 0 0 0 6.2 6.2L16 14l4.5 2.5-.8 3a2 2 0 0 1-2.1 1.4C10.4 20.3 3.7 13.6 3.1 6.4A2 2 0 0 1 4.5 4.3z'],
  ['On mobilise', 'Les anciens, les membres, la famille : pour un deuil, un mariage, une naissance, avec l’accord de la famille.', 'M9 5.3a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z M3 19.5c.7-3 3-4.6 6-4.6s5.3 1.6 6 4.6 M15.5 5.6a3.1 3.1 0 0 1 0 5.8 M17.5 14.9c1.8.5 3 1.9 3.5 4.1'],
];

function CeQuOnFait() {
  return (
    <section className="mc-fait" aria-labelledby="mc-fait">
      <h2 id="mc-fait">Ce que fait la maison</h2>
      <ul>
        {CE_QU_ON_FAIT.map(([t, p, d]) => (
          <li key={t}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
            <h3>{t}</h3><p>{p}</p>
          </li>))}
      </ul>
    </section>
  );
}

export default async function Chiffres() {
  let d: MaisonEnChiffres | null = null;
  try { d = await lire(); } catch (e) {
    if (fonctionManquante(e)) notFound();
    d = null;
  }

  const grands: { v: string; titre: string; sous?: string; fort?: boolean }[] = [];
  if (d) {
    if (d.familles_accompagnees != null) grands.push({ v: `${n(d.familles_accompagnees)} familles`, titre: 'orientées et accompagnées', sous: 'vers le bon service, avec un suivi jusqu’au bout', fort: true });
    else if (d.familles_orientees != null) grands.push({ v: `${n(d.familles_orientees)} familles`, titre: 'orientées vers le bon service', sous: 'avec un point de suivi pour savoir où elles en sont', fort: true });
    if (d.demarches_abouties_sur_10 != null) grands.push({ v: `${d.demarches_abouties_sur_10} sur 10`, titre: 'démarches abouties avec notre aide', sous: 'menées par les familles elles-mêmes, guidées étape par étape' });
    if (d.familles_mobilisees != null) grands.push({ v: `${n(d.familles_mobilisees)} familles`, titre: 'mobilisées pour être aux côtés des autres', sous: 'deuils, mariages, naissances annoncés avec accord' });
  }
  const petits: { v: string; titre: string }[] = [];
  if (d) {
    if (d.heures != null) petits.push({ v: `${n(d.heures)} h`, titre: d.benevoles != null ? `données par ${n(d.benevoles)} bénévoles` : 'données par les bénévoles' });
    else if (d.benevoles != null) petits.push({ v: n(d.benevoles), titre: 'bénévoles donnent de leur temps' });
    if (d.satisfaction_sur_10 != null) petits.push({ v: `${d.satisfaction_sur_10} sur 10`, titre: 'familles disent que l’aide leur a servi' });
    if (d.nouveaux_membres_annee != null) petits.push({ v: n(d.nouveaux_membres_annee), titre: 'nouveaux membres cette année' });
  }
  const rien = !grands.length && !petits.length;
  // Décision du président (28/12, 2 h 57) : les deuils accompagnés, à l'année seulement, seuil de 5 (« moins de 5 »), sans nom,
  // village ni date. maison_en_chiffres() renvoie deuils_annee (année civile en cours), null sous le seuil.
  if (d && !rien) petits.push({ v: d.deuils_annee != null ? n(d.deuils_annee) : 'moins de 5', titre: d.deuils_annee === 1 ? 'famille accompagnée dans un deuil cette année' : 'familles accompagnées dans un deuil cette année' });
  const depuis = d?.depuis ?? '2026-10-04';

  return (
    <CadreSite>
      <div className="mc">
        <header className="mc-intro">
          <p className="mc-sur">{d?.jusqu_au ? `Depuis l’ouverture, chiffres arrêtés au ${jour(d.jusqu_au)}` : 'Depuis l’ouverture'}</p>
          <h1>La maison en chiffres</h1>
          <p className="mc-chapo">Ce que la famille Diémé Kunda a fait ensemble depuis {mois(depuis)}. Ici, on compte ce que les familles ont mené avec notre aide, jamais à leur place.</p>
        </header>

        {rien ? (
          <section className="mc-bientot" aria-labelledby="mc-bientot">
            <h2 id="mc-bientot">{d ? 'Les premiers chiffres arrivent' : 'Les chiffres reviennent très vite'}</h2>
            <p>{d
              ? `La maison a ouvert ses portes en ${mois(depuis)}. Nous publions un chiffre seulement quand il est assez grand pour qu’on ne puisse reconnaître personne. La page se met à jour le 1er de chaque mois.`
              : 'Les chiffres ne peuvent pas être affichés pour le moment. Revenez dans quelques minutes.'}</p>
          </section>
        ) : (
          <>
            {grands.length > 0 && (
              <section className="mc-grands" aria-label="Les grands chiffres">
                {grands.map((g) => (
                  <div className={`mc-g${g.fort ? ' fort' : ''}`} key={g.titre}>
                    <p className="v">{g.v}</p><p className="t">{g.titre}</p>{g.sous && <p className="s">{g.sous}</p>}
                  </div>))}
              </section>)}
            {petits.length > 0 && (
              <section className="mc-petits" aria-label="Et aussi">
                {petits.map((p) => <div className="mc-g" key={p.titre}><p className="v">{p.v}</p><p className="t">{p.titre}</p></div>)}
              </section>)}
            {d?.valeur_euros != null && (
              <p className="mc-valeur">Le temps donné par les bénévoles représente environ <b>{n(d.valeur_euros)} €</b>, compté au SMIC horaire. Il est remercié, jamais payé.</p>)}
          </>
        )}

        {d?.temoignage?.texte && (
          <figure className="mc-histoire">
            <figcaption className="mc-lab">Une histoire</figcaption>
            <blockquote><p>{d.temoignage.texte}</p></blockquote>
            <p className="mc-qui">Une famille de la maison. Publié avec son accord{d.temoignage.forme === 'anonyme' ? ', sans son nom' : ''}.</p>
          </figure>)}

        {!!d?.demandes_les_plus_frequentes?.length && (
          <section className="mc-aides" aria-labelledby="mc-aides">
            <h2 id="mc-aides">Ce qu’on nous demande le plus</h2>
            <ul>{d.demandes_les_plus_frequentes.map((x) => <li key={x}>{x}</li>)}</ul>
          </section>)}

        <CeQuOnFait />
        <Rejoindre />

        <p className="mc-methode">{d?.methode ?? 'Chiffres tirés de l’application de la maison, sans aucun nom ni ville. Mis à jour le 1er de chaque mois. Un nombre sous 5 n’est jamais publié.'}
          {d?.mis_a_jour_le ? ` Dernière mise à jour : ${jour(d.mis_a_jour_le)}.` : ''}</p>
      </div>
    </CadreSite>
  );
}
