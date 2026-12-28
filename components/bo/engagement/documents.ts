// Les documents générés (maquettes 13 et 14) : attestation de bénévolat, convention d'engagement bénévole, lettre de mission,
// relevé du bénévolat pour l'AG. Les données viennent de la base (attestation_benevolat, finances_benevolat) ; ce fichier
// ne fait que la mise en page. Aucun reçu fiscal, aucun montant individuel hors de la trésorerie.
import type { Attestation, FinancesBenevolat, NatureTemps } from '@/lib/bo/types';
import { NATURES_TEMPS, heures } from '@/lib/bo/lexique';
import { h, pageDoc, MAISON, dateCourte, aujourdhui, eurosRonds, taux } from './outils';

const signataire = (s: string | null | undefined) => s ? `${h(s)}, pour la présidence` : 'La présidence';

/** Une page d'attestation par personne. */
export function pageAttestation(a: Attestation) {
  const natures = Object.entries(a.par_nature ?? {})
    .filter(([, m]) => (m ?? 0) > 0)
    .sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0))
    .map(([n, m]) => `<tr><td>${h(NATURES_TEMPS[n as NatureTemps] ?? n)}</td><td class="n">${h(heures(m ?? 0))}</td></tr>`).join('');
  const poles = (a.poles ?? []).length ? `, au sein ${a.poles.length > 1 ? 'des pôles' : 'du pôle'} ${h(a.poles.join(', '))}` : '';
  return pageDoc(`
    <h1>Attestation de bénévolat</h1>
    <p class="sous">Période du ${h(dateCourte(a.du))} au ${h(dateCourte(a.au))}</p>
    <p>Je soussigné(e), ${a.signataire ? h(a.signataire) + ', président(e)' : 'la présidence'} de ${h(MAISON.nom)}, ${h(MAISON.qui)},
      dont le siège est à ${h(MAISON.siege)}, atteste que <b>${h(a.nom)}</b> a donné de son temps à titre bénévole à la maison${poles},
      du ${h(dateCourte(a.du))} au ${h(dateCourte(a.au))}.</p>
    <div class="encadre"><p style="margin:0">Temps donné sur la période : <b>${h(heures(a.minutes))}</b>.</p></div>
    ${natures ? `<h2>Ses missions</h2><table><thead><tr><th>Mission</th><th class="n">Temps</th></tr></thead><tbody>${natures}
      <tr class="total"><td>Total</td><td class="n">${h(heures(a.minutes))}</td></tr></tbody></table>` : ''}
    <p>Ce temps est relevé dans l’application de la maison, au moment de chaque action, et validé par la direction du pôle ou la trésorerie.</p>
    <p class="mention">${h(a.mention || 'Ce n’est ni un salaire ni un reçu fiscal.')} La maison ne délivre pas de reçu fiscal.</p>
    <p>Fait à ${h(MAISON.ville)}, le ${h(dateCourte(aujourdhui()))}, pour servir et valoir ce que de droit.</p>
    <div class="signatures une"><div>${signataire(a.signataire)}<br>Signature et cachet</div></div>`);
}

export type DonneesConvention = { nom: string; pole: string; missions: string; debut: string; fin?: string; signataire?: string | null };

/** Convention d'engagement bénévole : le cadre, sans lien de subordination ni rémunération. */
export function pageConvention(c: DonneesConvention) {
  const prenom = h(c.nom.split(' ')[0] || c.nom);
  return pageDoc(`
    <h1>Convention d’engagement bénévole</h1>
    <p class="sous">À signer en deux exemplaires : un pour la maison, un pour le ou la bénévole.</p>
    <p><b>Entre</b> ${h(MAISON.nom)}, ${h(MAISON.qui)}, dont le siège est à ${h(MAISON.siege)}, représentée par ${c.signataire ? h(c.signataire) + ', président(e)' : 'sa présidence'}, ci-après « la maison » ;</p>
    <p><b>Et</b> ${h(c.nom)}, ci-après « le ou la bénévole ».</p>
    <h2>1. Ce qui est confié</h2>
    <p>${prenom} donne de son temps à la maison${c.pole ? `, au sein du pôle ${h(c.pole)}` : ''}, pour les missions suivantes :</p>
    <div class="encadre"><p style="margin:0;white-space:pre-line">${h(c.missions)}</p></div>
    <h2>2. Un engagement libre</h2>
    <p>L’engagement est libre et gratuit. Il n’existe ni lien de subordination ni rémunération. Chacun peut y mettre fin à tout moment, en prévenant simplement l’autre.</p>
    <h2>3. Ce que la maison s’engage à faire</h2>
    <ul>
      <li>Accueillir ${prenom}, lui présenter la charte, le règlement intérieur et les personnes avec qui il ou elle travaille.</li>
      <li>Confier des missions adaptées, et rester disponible pour en parler.</li>
      <li>Rembourser les frais engagés pour une mission, sur justificatif et après accord de la trésorerie.</li>
      <li>L’informer des garanties d’assurance qui couvrent les activités de la maison.</li>
      <li>Lui remettre, sur simple demande, une attestation de bénévolat.</li>
      <li>Compter son temps dans les comptes de la maison, au SMIC horaire. Ce n’est ni un salaire ni un reçu fiscal.</li>
    </ul>
    <h2>4. Ce que le ou la bénévole s’engage à faire</h2>
    <ul>
      <li>Respecter la charte et le règlement intérieur de la maison.</li>
      <li>Garder pour soi tout ce qu’il ou elle apprend des familles : leur situation, leurs échanges, leur santé.</li>
      <li>Ne jamais demander la religion, la nationalité ou la situation administrative d’une personne, ni un RIB ou un numéro de sécurité sociale.</li>
      <li>Laisser les questions de santé au seul pôle Solidarité, avec l’accord de la famille.</li>
      <li>Orienter et accompagner les familles, qui font elles-mêmes leurs démarches.</li>
      <li>Noter ses actions dans l’application, et prévenir en cas d’absence.</li>
    </ul>
    <h2>5. Durée</h2>
    <p>La convention prend effet le ${h(dateCourte(c.debut))}${c.fin ? ` et prend fin le ${h(dateCourte(c.fin))}` : ', pour une durée indéterminée'}.</p>
    <p>Fait à ${h(MAISON.ville)}, le ${h(dateCourte(aujourdhui()))}.</p>
    <div class="signatures"><div>Pour la maison : ${signataire(c.signataire)}</div><div>Le ou la bénévole : ${h(c.nom)}<br>« Lu et approuvé »</div></div>`);
}

export type DonneesMission = { nom: string; pole: string; titre: string; description: string; du: string; au?: string; lieu?: string;
  referent?: string; remunere: boolean; signataire?: string | null };

/** Lettre de mission : pour un bénévole ou un intervenant. Rémunéré : les conditions vont dans un contrat signé à part. */
export function pageMission(m: DonneesMission) {
  return pageDoc(`
    <h1>Lettre de mission</h1>
    <p class="sous">À l’attention de ${h(m.nom)}</p>
    <p>${h(m.nom.split(' ')[0] || m.nom)}, la maison vous confie la mission suivante${m.pole ? `, au sein du pôle ${h(m.pole)}` : ''}. Merci de l’avoir acceptée.</p>
    <h2>${h(m.titre)}</h2>
    <div class="encadre"><p style="margin:0;white-space:pre-line">${h(m.description)}</p></div>
    <table><tbody>
      <tr><th>Période</th><td>du ${h(dateCourte(m.du))}${m.au ? ` au ${h(dateCourte(m.au))}` : ', sans date de fin fixée'}</td></tr>
      ${m.lieu ? `<tr><th>Lieu</th><td>${h(m.lieu)}</td></tr>` : ''}
      ${m.referent ? `<tr><th>Votre référent</th><td>${h(m.referent)}</td></tr>` : ''}
      <tr><th>Conditions</th><td>${m.remunere
        ? 'Mission rémunérée. Le montant, le paiement et les obligations de chacun figurent dans le contrat d’intervention signé à part, relu par le service Juridique avant signature.'
        : 'Mission bénévole, sans rémunération. Les frais engagés pour la mission sont remboursés sur justificatif, après accord de la trésorerie.'}</td></tr>
    </tbody></table>
    <h2>Ce qu’on attend de chacun</h2>
    <ul>
      <li>Garder pour soi tout ce que l’on apprend des familles et des membres.</li>
      <li>Respecter la charte de la maison : aucune question sur la religion, la nationalité ou la situation administrative.</li>
      <li>Prévenir le référent en cas d’empêchement, et lui dire comment la mission s’est passée.</li>
    </ul>
    <p>Fait à ${h(MAISON.ville)}, le ${h(dateCourte(aujourdhui()))}.</p>
    <div class="signatures"><div>Pour la maison : ${signataire(m.signataire)}</div><div>${h(m.nom)}<br>« Bon pour accord »</div></div>`);
}

/** Relevé du bénévolat pour l'AG : heures par pôle, nombre de personnes, valeur totale ; aucun montant individuel. */
export function pageReleveAg(f: FinancesBenevolat) {
  const max = Math.max(1, ...f.par_pole.map((p) => p.minutes));
  const lignes = f.par_pole.map((p) => `<tr><td>${h(p.pole)}</td><td class="n">${h(heures(p.minutes))}</td><td style="width:45%"><div style="height:10px;border-radius:99px;background:#EDE4D8"><div style="height:10px;border-radius:99px;background:#1B283B;width:${Math.round((p.minutes / max) * 100)}%"></div></div></td></tr>`).join('');
  return pageDoc(`
    <h1>Le bénévolat dans la maison</h1>
    <p class="sous">${h(f.exercice)} · du ${h(dateCourte(f.du))} au ${h(dateCourte(f.au))}</p>
    <div class="chiffres">
      <div><b>${h(heures(f.minutes))}</b>données par l’équipe</div>
      <div><b>${h(f.personnes)}</b>personnes ont donné du temps${f.dont_bureau ? `, dont ${h(f.dont_bureau)} du bureau` : ''}</div>
      <div><b>${h(eurosRonds(f.valeur))}</b>de bénévolat valorisé</div>
      <div><b>${h(taux(f.taux))}</b>de l’heure, le SMIC horaire brut en vigueur</div>
    </div>
    <h2>Par pôle</h2>
    <table><thead><tr><th>Pôle</th><th class="n">Heures</th><th><span style="position:absolute;left:-9999px">Part</span></th></tr></thead><tbody>${lignes}
      <tr class="total"><td>Total</td><td class="n">${h(heures(f.minutes))}</td><td></td></tr></tbody></table>
    <h2>Pour les comptes</h2>
    <p>864, personnel bénévole (débit) : <b>${h(eurosRonds(f.comptes['864']))}</b> · 875, bénévolat (crédit) : <b>${h(eurosRonds(f.comptes['875']))}</b></p>
    <p class="mention">${h(f.comptes.note)}</p>
    <h2>Méthode</h2>
    <p class="mention">${h(f.methode)}</p>
    <p class="mention">Relevé sans aucun montant individuel. Merci à chacune et à chacun.</p>`);
}
