// Fonds d'avenir : les documents imprimables (A4 à la charte de la maison, « Imprimer ou enregistrer en PDF »).
// Les données viennent TOUTES de la base, figées au moment de l'émission (avenir_documents.donnees, avenir_contrats.texte) :
// ce fichier ne fait que la mise en page. Le texte du contrat n'est jamais réécrit ici : il est affiché tel qu'il a été signé.
// Tant que reglages.avenir_modeles_valides_le est vide, chaque document porte « Modèle à faire valider par Maître Afula ».
// Imports relatifs seulement : le même fichier sert à produire les exemples PDF (outils/avenir/exemples.mjs).
import { premiereMensualite } from './commun';
import { h, pageDoc, MAISON, dateCourte, aujourdhui, htmlDocument, ecrireDocument, type FenetreDoc } from '../bo/engagement/outils';

export type Donnees = Record<string, any>;

// ---------------------------------------------------------------- outils
const eur = (v: any) => { const x = Math.round(Number(v ?? 0) * 100) / 100; return `${x.toLocaleString('fr-FR', Number.isInteger(x) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`; };
/** « 1er mars 2028 » (ordinal pour le premier du mois). */
const premier = (t: string) => t.replace(/(^|\s)1 (?=[a-zéû])/g, '$11er ');
const jour = (v?: string | null) => (v ? premier(dateCourte(String(v))) : '');
const horodatage = (v?: string | null) => (v ? premier(new Date(v).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' })) : '');
const TYPES: Record<string, string> = { permis: 'permis de conduire', etudes: 'études ou formation', logement: 'logement', outil: 'outil de travail',
  entreprise: 'création d’activité', pret_bancaire: 'préparation d’un prêt bancaire', village: 'projet au village', autre: 'projet' };
const DECISIONS: Record<string, string> = { accorde: 'Accord', accorde_partiel: 'Accord en partie', reporte: 'Report', refuse: 'Refus' };
const AVIS: Record<string, string> = { accord: 'Accord', accord_partiel: 'Accord en partie', reporte: 'Report', refuse: 'Refus' };
const MOYENS: Record<string, string> = { virement: 'virement', prelevement: 'virement permanent', especes: 'espèces', cheque: 'chèque' };
const ACTIONS: Record<string, string> = { avenir_etape: 'Changement d’étape', avenir_declaration_liens: 'Déclaration de liens', avenir_deport: 'Déport',
  avenir_audition_tenue: 'Audition tenue', avenir_vote: 'Vote', avenir_decision: 'Décision', avenir_decision_confirmee: 'Décision confirmée', avenir_contrat_signe: 'Contrat signé',
  avenir_contrat_contresigne: 'Contrat contresigné', avenir_versement_prepare: 'Versement préparé', avenir_versement_valide: 'Versement validé',
  avenir_remboursement: 'Remboursement noté', avenir_amenagement: 'Aménagement', avenir_mediation_ouverte: 'Médiation ouverte',
  avenir_mediation_close: 'Médiation close', avenir_mise_en_demeure: 'Mise en demeure', avenir_abandon_creance: 'Abandon de créance',
  avenir_piece_ouverte: 'Pièce ouverte', decision_contre_majorite: 'Décision contre la majorité', avenir_conditions_levees: 'Condition suspensive levée (deux signatures)',
  avenir_conditions_levee_proposee: 'Levée de la condition proposée', avenir_conditions_ecart_propose: 'Mise à l’écart de la condition proposée',
  avenir_conditions_ecartees: 'Condition suspensive écartée (deux signatures)', avenir_conditions_proposition_refusee: 'Proposition sur la condition refusée',
  avenir_audition_fixee: 'Audition fixée', avenir_demande_reliee: 'Demande reliée', avenir_accord_tombe: 'Accord tombé (montant libéré)' };
const prenom = (nom?: string) => h(String(nom ?? '').split(' ')[0] || nom || '');

/** Montant en toutes lettres (même règle que la base : _avenir_en_lettres). */
export function enLettres(m: number): string {
  const u = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const d = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
  const ent = (n: number): string => {
    if (n < 20) return u[n];
    if (n < 100) {
      const c = Math.floor(n / 10); let r = n % 10;
      if (c === 7 || c === 9) r += 10;
      if (r === 0) return c === 8 ? 'quatre-vingts' : d[c];
      if ((r === 1 || r === 11) && c >= 2 && c <= 7) return `${d[c]} et ${u[r]}`;
      return `${d[c]}-${u[r]}`;
    }
    if (n < 1000) { const c = Math.floor(n / 100), r = n % 100; const t = c === 1 ? 'cent' : `${u[c]} cent`; return r === 0 ? t + (c > 1 ? 's' : '') : `${t} ${ent(r)}`; }
    if (n < 1e6) { const c = Math.floor(n / 1000), r = n % 1000; const t = c === 1 ? 'mille' : `${ent(c).replace(/(vingt|cent)s$/, '$1')} mille`; return r === 0 ? t : `${t} ${ent(r)}`; }
    const c = Math.floor(n / 1e6), r = n % 1e6; return `${ent(c)} million${c > 1 ? 's' : ''}${r ? ` ${ent(r)}` : ''}`;
  };
  const e = Math.floor(m), c = Math.round((m - e) * 100);
  return `${ent(e)} euro${e >= 2 ? 's' : ''}${c > 0 ? ` et ${ent(c)} centime${c >= 2 ? 's' : ''}` : ''}`;
}

const STYLE_AVENIR = `
@font-face { font-family: "Chiffres DK"; src: url("/polices/fraunces-latin-variable.woff2") format("woff2"); font-weight: 300 900; unicode-range: U+0030-0039; }
body { font-family: "Chiffres DK", "Atkinson Next", system-ui, sans-serif; font-size: 14px; line-height: 1.5; }
h1 { font-size: 24px; } h2 { font-size: 16px; margin: 12px 0 4px; } p { margin: 0 0 7px; } .sous, .ref { margin-bottom: 12px; }
.encadre { margin: 8px 0; padding: 8px 12px; }
header.doc { margin-bottom: 14px; padding-bottom: 8px; } footer.doc { margin-top: 10px; padding-top: 6px; font-size: 10.5px; break-inside: avoid; }
th, td { padding: 5px 8px; } .signatures { margin-top: 14px; } .signatures div { min-height: 48px; }
.signatures.une { break-inside: avoid; }
.modele { border: 2px dashed #9A3B2E; color: #7A2E24; background: #FBF1EE; border-radius: 10px; padding: 8px 12px; font-size: 13px; font-weight: 700; margin: 0 0 16px; }
.ref { font-size: 13px; color: #5A606B; margin: -4px 0 18px; }
.contrat h1 { font-size: 24px; margin-top: 6px; }
.contrat h1 + p { color: #5A606B; font-size: 13px; }
.contrat h2 { font-size: 16px; margin-top: 16px; }
.contrat p, .contrat li { font-size: 14px; }
.contrat .saut { margin-top: 30px; padding-top: 14px; border-top: 2px solid #947352; }
.contrat h2, .lettre h2 { break-after: avoid; }
.mention-texte, .signatures, .preuve, tr { break-inside: avoid; }
.mention-texte { font: 600 16px/1.4 "Fraunces", Georgia, serif; border: 1.5px solid #CDBFAC; border-radius: 10px; padding: 10px 14px; background: #FAF7F2; }
.sig img { max-height: 70px; max-width: 220px; display: block; margin: 6px 0; }
.preuve { font-size: 12px; color: #5A606B; border-top: 1px solid #E2D9CC; margin-top: 18px; padding-top: 8px; }
.preuve code, .empreinte { font: 11px/1.4 ui-monospace, Menlo, monospace; word-break: break-all; }
.etat-payee { color: #2F6B3F; font-weight: 700; } .etat-en_retard { color: #9A3B2E; font-weight: 700; }
.lettre p { font-size: 15px; }
.dest { margin: 0 0 18px auto; max-width: 300px; font-size: 14px; }
.case { display: inline-block; width: 14px; height: 14px; border: 1.5px solid #1B283B; border-radius: 3px; margin-right: 6px; vertical-align: -2px; text-align: center; font-size: 11px; line-height: 12px; }
`;

const modele = (dd: Donnees) => (dd?.modele ? `<p class="modele">${h(dd.modele)}</p>` : '');
const reference = (dd: Donnees, extra = '') => `<p class="ref">Dossier ${h(dd.dossier ?? '')}${dd.numero_document ? ` · document n° ${h(dd.numero_document)}` : ''}${extra}</p>`;
const fait = (le?: string) => `<p>Fait à ${h(MAISON.ville)}, le ${h(jour(le ?? aujourdhui()))}.</p>`;

// ---------------------------------------------------------------- contrat (texte figé en base)
/** Le mini-format du texte signé : « # » titre, « ## » intertitre, « - » liste, « > » encadré. */
export function texteVersHtml(texte: string) {
  const lignes = String(texte ?? '').split('\n');
  let html = ''; let liste = false; let premierTitre = true;
  const fermer = () => { if (liste) { html += '</ul>'; liste = false; } };
  for (const l of lignes) {
    if (!l.trim()) { fermer(); continue; }
    if (l.startsWith('## ')) { fermer(); html += `<h2>${h(l.slice(3))}</h2>`; }
    else if (l.startsWith('# ')) { fermer(); html += `<h1${premierTitre ? '' : ' class="saut"'}>${h(l.slice(2))}</h1>`; premierTitre = false; }
    else if (l.startsWith('- ')) { if (!liste) { html += '<ul>'; liste = true; } html += `<li>${h(l.slice(2))}</li>`; }
    else if (l.startsWith('> ')) { fermer(); html += /Modèle à faire valider/.test(l) ? `<p class="modele">${h(l.slice(2))}</p>` : `<p class="mention-texte">${h(l.slice(2))}</p>`; }
    else { fermer(); html += `<p>${h(l)}</p>`; }
  }
  fermer();
  return html;
}

export function pageContrat(c: Donnees) {
  const pret = Number(c.montant_pret) > 0;
  const signe = !!c.signe_le;
  return pageDoc(`<div class="contrat">${texteVersHtml(c.texte)}
    <h2>Signatures</h2>
    <div class="signatures">
      <div class="sig"><b>${pret ? 'L’emprunteur' : 'Le bénéficiaire'}</b> : ${h(c.emprunteur ?? '')}<br>
        ${signe ? `${c.signature_image ? `<img src="${h(c.signature_image)}" alt="Signature">` : ''}
          ${c.mention ? `Mention écrite : « ${h(c.mention)} »<br>` : ''}Signé dans l’application le ${h(horodatage(c.signe_le))}`
        : `${pret ? `Mention à écrire à la main :<br>« ${h(c.mention_attendue ?? '')} »<br><br>` : ''}« Lu et approuvé », date et signature :<br><br><br>`}</div>
      <div class="sig"><b>Pour la maison</b>, la présidence${c.contresigne_par ? ` : ${h(c.contresigne_par)}` : ''}<br>
        ${c.contresigne_le ? `${c.contresignature_image ? `<img src="${h(c.contresignature_image)}" alt="Signature">` : ''}Contresigné le ${h(horodatage(c.contresigne_le))}` : 'Date et signature'}</div>
    </div>
    ${signe ? `<p class="preuve">Signé dans l’application : texte ${h(c.version ?? '')}, empreinte SHA-256 <code>${h(c.empreinte ?? '')}</code>.
      Toute modification du texte change l’empreinte. La date et l’heure de chaque signature sont conservées par la maison.</p>`
      : `<p class="preuve">Exemplaire papier, à signer à la main en deux exemplaires (un pour chaque partie) ; l’emprunteur écrit lui-même la mention ci-dessus. Texte ${h(c.version ?? '')}, empreinte <code>${h(c.empreinte ?? '')}</code>.</p>`}</div>`);
}

// ---------------------------------------------------------------- décision motivée
export function pageDecision(dd: Donnees) {
  const accord = dd.decision === 'accorde' || dd.decision === 'accorde_partiel';
  const votants = (dd.votants ?? []) as Donnees[]; const deportes = (dd.deportes ?? []) as Donnees[];
  const n = Number(dd.mensualite) > 0 ? Math.ceil(Number(dd.montant_pret) / Number(dd.mensualite)) : 0;
  return pageDoc(`${modele(dd)}
    <h1>Décision de la commission du Fonds d’avenir</h1>
    ${reference(dd, ` · ${h(jour(dd.decide_le))}`)}
    <p>À l’attention de <b>${h(dd.demandeur)}</b>${dd.beneficiaire ? `, pour le projet de ${h(dd.beneficiaire)}` : ''}.</p>
    <p>Votre projet : « ${h(dd.titre)} » (${h(TYPES[dd.type] ?? 'projet')})${dd.cout_total ? `, coût ${eur(dd.cout_total)}` : ''}${dd.montant_demande ? `, montant demandé ${eur(dd.montant_demande)}` : ''}. Dossier déposé le ${h(jour(dd.depose_le))}${dd.audition_le ? `, audition le ${h(jour(dd.audition_le))}` : ''}.</p>
    <h2>La décision : ${h(DECISIONS[dd.decision] ?? dd.decision)}</h2>
    ${accord ? `<div class="encadre">
      ${Number(dd.montant_aide) > 0 ? `<p>Part donnée : <b>${eur(dd.montant_aide)}</b> — elle ne se rembourse pas.</p>` : ''}
      ${Number(dd.montant_pret) > 0 ? `<p>Part prêtée à 0 %, sans frais : <b>${eur(dd.montant_pret)}</b>, en ${n} mensualité${n > 1 ? 's' : ''} d’environ ${eur(dd.mensualite)}, ${premiereMensualite(dd.differe_mois)}.</p>` : ''}
      ${dd.conditions_suspensives ? `<p><b>Condition à remplir avant tout versement</b> : ${h(dd.conditions_suspensives)}${dd.conditions_avant ? `, avant le ${h(jour(dd.conditions_avant))} (passé cette date, l’accord tombe)` : ''}.</p>` : ''}
      <p style="margin:0">L’argent est versé directement au prestataire, sur facture ou devis, jamais en espèces.</p></div>` : ''}
    <h2>Pourquoi</h2><p style="white-space:pre-line">${h(dd.motifs)}</p>
    ${dd.conditions ? `<h2>${accord ? 'Conditions' : 'Nos conseils pour la suite'}</h2><p style="white-space:pre-line">${h(dd.conditions)}</p>` : ''}
    <h2>Comment la commission a décidé</h2>
    <p>Ont voté : ${votants.map((v) => h(v.nom)).join(', ') || '—'} (${Number(dd.pour ?? 0)} pour, ${Number(dd.refus ?? 0)} refus, ${Number(dd.report ?? 0)} report).
      ${deportes.length ? `Se sont retirés, comme le prévoit le règlement : ${deportes.map((x) => `${h(x.nom)} (${h(x.motif)})`).join(', ')}.` : 'Aucun membre ne s’est retiré.'}
      ${dd.contre_majorite ? ' La décision s’écarte de la majorité des votes : le motif en est conservé avec la décision.' : ''}
      ${Number(dd.deports_leves) > 0 ? ` ${Number(dd.deports_leves)} déport d’office pour un lien éloigné a été levé, sur motif écrit du président contresigné par la trésorière.` : ''}
      ${dd.confirmation ? ` Décision prise le ${h(jour(dd.decide_le_initial))}, avant la mise à jour des règles du Fonds, et confirmée le ${h(jour(dd.decide_le))} (seuls les votes des membres actuels de la commission comptent).` : ''}</p>
    <h2>Et maintenant</h2>
    ${accord ? `<p>Votre ${Number(dd.montant_pret) > 0 ? 'contrat de prêt' : 'convention d’aide'} est prêt à signer dans votre espace, rubrique « Fonds d’avenir ». Rien n’est versé avant votre signature et celle de la présidence.</p>` : ''}
    <p>Si vous n’êtes pas d’accord, vous pouvez demander à la commission de réexaminer votre dossier, dans les deux mois, en lui écrivant depuis votre espace et en apportant un élément nouveau. ${dd.decision === 'refuse' || dd.decision === 'reporte' ? 'Vous pouvez aussi déposer un nouveau dossier quand votre projet aura avancé.' : ''}</p>
    <p class="mention">Décision confidentielle : elle n’est communiquée qu’à vous. Le rapport à l’assemblée générale ne donne ni nom ni montant par personne.</p>
    ${fait(dd.decide_le)}
    <div class="signatures une"><div>${h(dd.signataire ?? '')}, ${h(dd.qualite ?? 'pour la commission')}</div></div>`);
}

// ---------------------------------------------------------------- PV de commission (interne) et extrait pour l'AG
export function pagePV(dd: Donnees) {
  const votants = (dd.votants ?? []) as Donnees[]; const deportes = (dd.deportes ?? []) as Donnees[];
  const accord = dd.decision === 'accorde' || dd.decision === 'accorde_partiel';
  return pageDoc(`${modele(dd)}
    <h1>Procès-verbal de la commission du Fonds d’avenir</h1>
    ${reference(dd, ' · CONFIDENTIEL — réservé à la commission et au bureau')}
    <p>Séance du ${h(jour(dd.decide_le))}${dd.lieu ? `, ${h(dd.lieu)}` : ''}. Dossier de <b>${h(dd.demandeur)}</b> : « ${h(dd.titre)} » (${h(TYPES[dd.type] ?? 'projet')}).
      ${dd.audition_le ? `Audition le ${h(jour(dd.audition_le))} (${dd.audition_mode === 'visio' ? 'en visio' : dd.audition_mode === 'huis_clos' ? 'à huis clos' : 'en famille'}).` : ''}</p>
    <p>${dd.audition_tenue_le ? (dd.sans_audition_motif ? `Pas d’audition : ${h(dd.sans_audition_motif)}.` : `Audition tenue le ${h(jour(dd.audition_tenue_le))}. Présents : ${h(dd.audition_presents ?? '')}.`) : ''}</p>
    <p>Quorum requis : ${Math.max(3, Number(dd.quorum ?? 3))} votants hors déport (membres de la commission au moment du vote). Votants : ${votants.length}. ${votants.length >= Math.max(3, Number(dd.quorum ?? 3)) ? 'Le quorum est atteint.' : '<b>Le quorum n’est pas atteint.</b>'} Secrétaire de séance : ${h(dd.secretaire)}.</p>
    <h2>Votes</h2>
    <table><thead><tr><th>Membre</th><th>Avis</th><th class="n">Note sur 100</th></tr></thead><tbody>
      ${votants.map((v) => `<tr><td>${h(v.nom)}</td><td>${h(AVIS[v.avis] ?? v.avis ?? '')}</td><td class="n">${v.total ?? ''}</td></tr>`).join('')}
      <tr class="total"><td>Résultat</td><td>${Number(dd.pour ?? 0)} pour, ${Number(dd.refus ?? 0)} refus, ${Number(dd.report ?? 0)} report</td><td class="n">${dd.moyenne ?? ''}</td></tr></tbody></table>
    <h2>Déports</h2>
    ${(dd.deports_leves ?? []).length ? `<p class="encadre">Déport(s) d’office levé(s), sur motif écrit du président contresigné par la trésorière : ${(dd.deports_leves as Donnees[]).map((l) => `${h(l.nom)} (« ${h(l.motif)} »)`).join(' ; ')}.</p>` : ''}
    ${deportes.length ? `<table><thead><tr><th>Membre</th><th>Motif</th></tr></thead><tbody>${deportes.map((x) => `<tr><td>${h(x.nom)}</td><td>${h(x.motif)}</td></tr>`).join('')}</tbody></table>
      <p class="mention">Les membres déportés n’ont participé ni à l’audition, ni au vote, ni à la signature de la décision.</p>` : '<p>Aucun déport.</p>'}
    <h2>Décision</h2>
    <p><b>${h(DECISIONS[dd.decision] ?? dd.decision)}</b>${accord ? ` : part donnée ${eur(dd.montant_aide)}, part prêtée ${eur(dd.montant_pret)}${Number(dd.montant_pret) > 0 ? ` sur ${dd.duree_mois} mois, différé de ${dd.differe_mois} mois` : ''}` : ''}. ${dd.confirmee_le ? `Décision d’avant la mise à jour des règles, confirmée le ${h(jour(dd.confirmee_le))} par ${h(dd.signataire_decision)}` : `Signée par ${h(dd.signataire_decision)}`}.</p>
    ${dd.conditions_suspensives ? `<p><b>Condition à lever avant tout versement :</b> ${h(dd.conditions_suspensives)}.</p>` : ''}
    <p style="white-space:pre-line"><b>Motifs :</b> ${h(dd.motifs)}</p>
    ${dd.conditions ? `<p style="white-space:pre-line"><b>${accord ? 'Conditions' : 'Conseils'} :</b> ${h(dd.conditions)}</p>` : ''}
    ${dd.contre_majorite ? `<p><b>Décision contraire à la majorité des votes.</b> Motif : ${h(dd.motif_ecart)}</p>` : ''}
    ${dd.dirigeant ? '<p class="encadre">Le demandeur exerce une fonction de direction dans la maison : cette aide sera signalée au rapport de l’assemblée générale (sans nom ni montant individuel).</p>' : ''}
    ${dd.observations ? `<h2>Observations</h2><p style="white-space:pre-line">${h(dd.observations)}</p>` : ''}
    ${(dd.chronologie ?? []).length ? `<h2>Chronologie du dossier (journal)</h2><table><tbody>${(dd.chronologie as Donnees[]).map((c) => `<tr><td>${h(horodatage(c.le))}</td><td>${h(ACTIONS[c.action] ?? c.action)}</td><td>${h(c.par ?? '')}</td></tr>`).join('')}</tbody></table>` : ''}
    <div class="signatures"><div>Le ou la secrétaire de séance : ${h(dd.secretaire)}</div><div>Pour la commission : ${h(dd.signataire_decision)}</div></div>`);
}

/** Extrait pour l'assemblée générale : aucun nom, aucun montant par personne. */
export function pageRapportAG(r: Donnees) {
  const dec = r.decisions ?? {}; const typ = r.par_type ?? {};
  if (r.non_detaille) return pageDoc(`
    <h1>Fonds d’avenir : rapport à l’assemblée générale</h1>
    <p class="ref">Du ${h(jour(r.du))} au ${h(jour(r.au))} · édité le ${h(jour(r.edite_le ?? aujourdhui()))}</p>
    <div class="chiffres"><div><b>${Number(r.deposes ?? 0)}</b>dossiers déposés</div><div><b>${Number(r.decisions_nombre ?? 0)}</b>décisions</div></div>
    <p class="encadre">Moins de 3 dossiers aidés sur la période : les montants ne sont pas détaillés, pour qu’on ne puisse reconnaître personne.</p>
    <p>Déports notés en commission : ${Number(r.deports ?? 0)}${Number(r.deports_leves) > 0 ? ` ; déport(s) d’office levé(s) : ${Number(r.deports_leves)}` : ''}. Chaque décision est écrite et motivée ; les membres liés au demandeur se retirent.</p>`);
  return pageDoc(`
    <h1>Fonds d’avenir : rapport à l’assemblée générale</h1>
    <p class="ref">Du ${h(jour(r.du))} au ${h(jour(r.au))} · sans nom ni montant par personne · édité le ${h(jour(r.edite_le ?? aujourdhui()))}</p>
    <div class="chiffres">
      <div><b>${Number(r.deposes ?? 0)}</b>dossiers déposés</div>
      <div><b>${Object.values(dec).reduce((s: number, v: any) => s + Number(v), 0)}</b>décisions</div>
      <div><b>${eur(r.aide_versee)}</b>aides données (versées aux prestataires)</div>
      <div><b>${eur(r.pret_verse)}</b>prêts à 0 % versés</div>
      <div><b>${eur(r.rembourse)}</b>remboursés par les bénéficiaires</div>
      <div><b>${Number(r.abandons ?? 0)}</b>dette(s) abandonnée(s) par le bureau</div>
    </div>
    <h2>Décisions</h2>
    <table><tbody>${Object.entries(dec).map(([k, v]) => `<tr><td>${h(DECISIONS[k] ?? k)}</td><td class="n">${v}</td></tr>`).join('') || '<tr><td>Aucune</td><td></td></tr>'}</tbody></table>
    <h2>Projets soutenus, par type</h2>
    <table><tbody>${Object.entries(typ).map(([k, v]) => `<tr><td>${h(TYPES[k] ?? k)}</td><td class="n">${v}</td></tr>`).join('') || '<tr><td>Aucun</td><td></td></tr>'}</tbody></table>
    <h2>Transparence</h2>
    <p>Aides accordées à des membres exerçant une fonction de direction : <b>${r.dirigeants?.masque ? 'moins de 3' : Number(r.dirigeants?.nombre ?? 0)}</b>${r.dirigeants?.masque ? ' (montant non détaillé)' : `, pour un total de <b>${eur(r.dirigeants?.total ?? 0)}</b>`}. Déports notés en commission : ${Number(r.deports ?? 0)}${Number(r.deports_leves) > 0 ? ` ; déport(s) d’office levé(s) : ${Number(r.deports_leves)}` : ''}.</p>
    <p class="mention">Chaque décision est écrite et motivée ; les membres liés au demandeur se retirent. Les détails restent confidentiels.</p>`);
}

// ---------------------------------------------------------------- déclaration de liens
const LIBELLES_LIENS: Record<string, string> = { meme_foyer: 'même foyer', conjoint: 'conjoint', parent_enfant: 'parent ou enfant', frere_soeur: 'frère ou sœur',
  grand_parent: 'grand-parent ou petit-enfant', associe: 'associé ou employeur', accompagnant: 'a aidé à préparer le dossier',
  oncle_tante: 'oncle, tante, neveu ou nièce', cousin: 'cousin', autre: 'autre lien' };
export function pageDeclaration(dd: Donnees) {
  const [titre, ...corps] = String(dd.texte ?? '').split('\n');
  const liens = (dd.liens ?? []) as string[];
  return pageDoc(`${modele(dd)}
    <h1>${h(titre)}</h1>
    <p class="ref">Membre de la commission : ${h(dd.membre)}</p>
    ${corps.map((l) => `<p>${h(l)}</p>`).join('')}
    <h2>Ma déclaration</h2>
    <p><span class="case">${dd.aucun_lien ? '✓' : ''}</span>Je n’ai aucun lien avec la personne qui dépose ce dossier.</p>
    <p><span class="case">${liens.length ? '✓' : ''}</span>J’ai le ou les liens suivants : ${liens.map((l) => h(LIBELLES_LIENS[l] ?? l)).join(', ') || '—'}${dd.precision ? ` (${h(dd.precision)})` : ''}.</p>
    <p><span class="case">${dd.deport ? '✓' : ''}</span>Je me retire de ce dossier${dd.motif ? ` : ${h(dd.motif)}` : ''}.</p>
    <div class="signatures une"><div class="sig">${h(dd.membre)}<br>Signé dans l’application le ${h(horodatage(dd.signe_le))}</div></div>
    <p class="preuve">Texte ${h(dd.version)}, empreinte SHA-256 <code>${h(dd.empreinte)}</code>.</p>`);
}

// ---------------------------------------------------------------- argent : attestation de versement, quittance, échéancier
export function pageAttestationVersement(dd: Donnees) {
  return pageDoc(`${modele(dd)}
    <h1>Attestation de versement</h1>
    ${reference(dd)}
    <p>${h(MAISON.nom)}, ${h(MAISON.qui)}, atteste avoir versé le <b>${h(jour(dd.valide_le))}</b> la somme de <b>${eur(dd.montant)}</b> (${h(enLettres(Number(dd.montant)))})
      à <b>${h(dd.prestataire)}</b>, sur la pièce « ${h(dd.reference)} », pour le projet « ${h(dd.titre)} » de ${h(dd.beneficiaire_nom)}${dd.pour ? ` (pour ${h(dd.pour)})` : ''}.</p>
    <div class="encadre">
      <p>Ce versement est ${dd.part === 'aide' ? 'une <b>part donnée</b> : il ne se rembourse pas' : 'une <b>part prêtée à 0 %</b> : elle se rembourse selon l’échéancier du contrat, sans intérêt ni frais'}.</p>
      <p style="margin:0">Déjà versé sur ce dossier : part donnée ${eur(dd.total_aide_verse)} sur ${eur(dd.montant_aide)} · part prêtée ${eur(dd.total_pret_verse)} sur ${eur(dd.montant_pret)}.</p>
    </div>
    <p>Le versement a été fait par virement directement au prestataire, jamais en espèces. Il a été préparé par ${h(dd.prepare_par)} et validé par ${h(dd.valide_par)} (double accord de la présidence et de la trésorerie).</p>
    <p class="mention">Ce document n’est pas un reçu fiscal.</p>
    ${fait(dd.valide_le)}
    <div class="signatures une"><div>Pour la maison : ${h(dd.valide_par)}</div></div>`);
}

export function pageQuittance(dd: Donnees) {
  return pageDoc(`${modele(dd)}
    <h1>Quittance de remboursement</h1>
    ${reference(dd)}
    <p>${h(MAISON.nom)} reconnaît avoir reçu de <b>${h(dd.emprunteur)}</b>, le <b>${h(jour(dd.date_paiement))}</b>${dd.moyen ? `, par ${h(MOYENS[dd.moyen] ?? dd.moyen)}` : ''},
      la somme de <b>${eur(dd.montant)}</b> (${h(enLettres(Number(dd.montant)))}), en remboursement du prêt sans intérêt du Fonds d’avenir.</p>
    <table><tbody>
      <tr><td>Prêté (versé au prestataire)</td><td class="n">${eur(dd.prete)}</td></tr>
      <tr><td>Remboursé à ce jour, ce paiement compris</td><td class="n">${eur(dd.rendu)}</td></tr>
      <tr class="total"><td>Reste dû</td><td class="n">${eur(dd.reste)}</td></tr></tbody></table>
    ${Number(dd.reste) <= 0 ? '<p class="encadre">Le prêt est entièrement remboursé. Merci : chaque euro rendu permet d’aider le suivant.</p>' : '<p>Merci. Chaque euro rendu permet d’aider le suivant.</p>'}
    <p class="mention">Quittance valant reçu pour ce paiement. Ce n’est pas un reçu fiscal.</p>
    ${fait(dd.date_paiement)}
    <div class="signatures une"><div>Pour la trésorerie : ${h(dd.tresorier)}</div></div>`);
}

const ETATS: Record<string, string> = { payee: 'Payée', partielle: 'En partie', a_venir: 'À venir', en_retard: 'En retard' };
export function pageEcheancier(dd: Donnees) {
  const e = (dd.echeances ?? []) as Donnees[];
  return pageDoc(`${modele(dd)}
    <h1>Échéancier du prêt</h1>
    ${reference(dd, ` · état au ${h(jour(dd.au ?? aujourdhui()))}`)}
    <p>${h(dd.emprunteur ?? '')} · prêt sans intérêt de ${eur(dd.prete ?? dd.montant_pret)} · remboursé : ${eur(dd.rendu)} · reste : ${eur(dd.reste)}.</p>
    <table><thead><tr><th>N°</th><th>Date</th><th class="n">Montant</th><th class="n">Payé</th><th>État</th></tr></thead><tbody>
      ${e.map((x) => `<tr><td>${x.rang}</td><td>${h(jour(x.date_echeance))}</td><td class="n">${eur(x.montant)}</td><td class="n">${eur(x.paye)}</td><td class="etat-${h(x.etat)}">${h(ETATS[x.etat] ?? x.etat)}</td></tr>`).join('')}
    </tbody></table>
    <p>Sans intérêt, sans frais, sans pénalité. Vous pouvez rembourser plus tôt à tout moment. Un coup dur ? Demandez une pause ou plus de temps depuis votre espace : la commission répond par écrit.</p>`);
}

// ---------------------------------------------------------------- retard : rappel, médiation, mise en demeure
export function pageRappel(dd: Donnees) {
  return pageDoc(`${modele(dd)}<div class="lettre">
    <h1>Un petit rappel</h1>
    ${reference(dd, ` · ${h(jour(dd.le))}`)}
    <p>Bonjour ${prenom(dd.emprunteur)},</p>
    <p>La mensualité du ${h(jour(dd.date_echeance))} de votre prêt du Fonds d’avenir (${eur(dd.montant)}) n’est pas encore arrivée. Cela peut arriver à tout le monde.</p>
    <ul>
      <li>Si c’est un oubli : un virement sur le compte de la maison suffit (les coordonnées sont dans votre espace). Pensez au virement permanent : vous n’aurez plus à y penser.</li>
      <li>Si c’est difficile en ce moment : dites-le simplement, depuis votre espace (« Demander une pause ou plus de temps »). La commission peut suspendre les mensualités ou allonger la durée, sans frais.</li>
    </ul>
    <p>Reste à rembourser : ${eur(dd.reste)}. Aucune pénalité n’est ajoutée, et cette lettre reste entre vous et la trésorerie.</p>
    <p>Avec toute notre affection,</p>
    <div class="signatures une"><div>La trésorerie de ${h(MAISON.nom)}</div></div></div>`);
}

export function pageMediation(dd: Donnees) {
  return pageDoc(`${modele(dd)}<div class="lettre">
    <h1>Proposition de médiation familiale</h1>
    ${reference(dd)}
    <p>Bonjour ${prenom(dd.emprunteur)},</p>
    <p>Votre prêt du Fonds d’avenir a pris du retard${Number(dd.jours_retard) > 0 ? ` (${dd.jours_retard} jours)` : ''}. Avant toute autre démarche, la famille vous propose une rencontre avec <b>${h(dd.aine)}</b>${dd.le ? `, le ${h(jour(dd.le))}` : ''}, pour parler ensemble de votre situation et trouver un rythme possible.</p>
    <ul>
      <li>La médiation est libre : vous pouvez proposer une autre date, un autre aîné, ou venir accompagné.</li>
      <li>Ce qui s’y dit reste confidentiel. Il n’y a ni pénalité ni frais.</li>
      <li>Ce qui est convenu (pause, nouvel échéancier) est écrit et vous est remis dans votre espace.</li>
    </ul>
    <p>Reste à rembourser : ${eur(dd.reste)}.</p>
    <div class="signatures une"><div>Pour la commission : ${h(dd.ouverte_par)}</div></div></div>`);
}

export function pageMiseEnDemeure(dd: Donnees) {
  const a = dd.adresse as Donnees | null;
  return pageDoc(`<p class="modele">${h(dd.modele ?? 'Modèle')} Ne pas envoyer avant sa relecture par l’avocate. Envoi en lettre recommandée avec accusé de réception.</p><div class="lettre">
    <div class="dest">${h(dd.emprunteur)}<br>${a ? `${h(a.adresse)}${a.complement ? `<br>${h(a.complement)}` : ''}<br>${h(a.code_postal ?? '')} ${h(a.ville)}${a.pays && a.pays !== 'France' ? `<br>${h(a.pays)}` : ''}` : '<i>Adresse postale à compléter</i>'}</div>
    <h1>Mise en demeure de payer</h1>
    ${reference(dd, ' · lettre recommandée avec accusé de réception')}
    <p><b>Objet :</b> prêt sans intérêt du Fonds d’avenir${dd.contrat_signe_le ? ` signé le ${h(jour(dd.contrat_signe_le))}` : ''}.</p>
    <p>Madame, Monsieur,</p>
    <p>Par contrat${dd.contrat_signe_le ? ` signé le ${h(jour(dd.contrat_signe_le))}` : ''}, ${h(MAISON.nom)} vous a consenti un prêt sans intérêt de ${eur(dd.montant_pret)}, versé directement à votre prestataire.
      À ce jour, vous avez remboursé ${eur(dd.rendu)}. Les mensualités échues et non payées${dd.retard_depuis ? ` depuis le ${h(jour(dd.retard_depuis))}` : ''} s’élèvent à <b>${eur(dd.echu_impaye)}</b>.</p>
    <p>Depuis, nous vous avons adressé des rappels, un membre de la trésorerie a cherché à vous joindre${dd.mediation_aine ? `, et une médiation familiale vous a été proposée avec ${h(dd.mediation_aine)}${dd.mediation_le ? ` le ${h(jour(dd.mediation_le))}` : ''}` : ''}. Ces démarches n’ont pas permis de trouver une solution.</p>
    <p>Par décision du bureau du ${h(jour(dd.decision_bureau_le))}, nous vous mettons en demeure de régler la somme de <b>${eur(dd.echu_impaye)}</b> (${h(enLettres(Number(dd.echu_impaye)))}) dans un délai de <b>${Number(dd.delai_jours)} jours</b> à compter de la réception de cette lettre, ou, dans le même délai, de prendre contact avec nous pour convenir d’un nouvel échéancier. Le reste du prêt (${eur(Number(dd.reste) - Number(dd.echu_impaye))}) continue d’être dû selon l’échéancier.</p>
    <p>À défaut, la maison pourra demander au tribunal compétent le paiement des sommes dues (procédure d’injonction de payer). La maison ne réclame ni intérêt de retard ni pénalité.</p>
    <p>La présente lettre vaut mise en demeure au sens de l’article 1344 du Code civil.</p>
    <p>Nous restons disponibles pour en parler : contactdiemekunda@gmail.com.</p>
    ${fait(dd.le)}
    <div class="signatures"><div>${h(dd.president)}, pour la présidence de ${h(MAISON.nom)}</div><div>Copie : ${h(dd.avocate)}</div></div></div>`);
}

// ---------------------------------------------------------------- fin : soldé ou abandon
export function pageAttestationFin(dd: Donnees) {
  const solde = dd.issue === 'solde';
  return pageDoc(`${modele(dd)}
    <h1>${solde ? 'Attestation de fin de prêt' : 'Attestation de clôture'}</h1>
    ${reference(dd)}
    ${solde
      ? `<p>${h(MAISON.nom)} atteste que <b>${h(dd.emprunteur)}</b> a remboursé intégralement, le ${h(jour(dd.fin_le))}, le prêt sans intérêt de ${eur(dd.montant_pret)} (${h(enLettres(Number(dd.montant_pret)))}) que la maison lui avait consenti au titre du Fonds d’avenir.</p>
         <p>${prenom(dd.emprunteur)} ne doit plus rien à la maison au titre de ce dossier.</p>
         <p class="encadre">Merci. Votre remboursement permet à la maison d’aider un autre membre de la famille.</p>`
      : `<p>Par décision du bureau, ${h(MAISON.nom)} renonce à demander à <b>${h(dd.emprunteur)}</b> le reste du prêt sans intérêt du Fonds d’avenir, soit ${eur(dd.abandonne)} sur ${eur(dd.montant_pret)} (${eur(dd.rendu)} avaient été remboursés).</p>
         <p>${prenom(dd.emprunteur)} ne doit plus rien à la maison au titre de ce dossier. Cette décision est définitive et ne sera jamais rendue publique.</p>`}
    ${fait(dd.fin_le)}
    <div class="signatures une"><div>Pour la présidence de ${h(MAISON.nom)}</div></div>`);
}

// ---------------------------------------------------------------- ouvrir un document
export const TITRES: Record<string, string> = {
  decision: 'Décision de la commission', pv: 'Procès-verbal de commission', contrat: 'Contrat signé', attestation_versement: 'Attestation de versement',
  quittance: 'Quittance de remboursement', rappel: 'Rappel', mise_en_demeure: 'Mise en demeure', attestation_fin: 'Attestation de fin',
  mediation: 'Proposition de médiation', echeancier: 'Échéancier', declaration_liens: 'Déclaration de liens', rapport_ag: 'Rapport à l’AG',
};

/** Les pages A4 d'un document du Fonds d'avenir, d'après sa nature. */
export function pagesDocument(nature: string, dd: Donnees): string {
  switch (nature) {
    case 'decision': return pageDecision(dd);
    case 'pv': return pagePV(dd);
    case 'contrat': return pageContrat(dd);
    case 'attestation_versement': return pageAttestationVersement(dd);
    case 'quittance': return pageQuittance(dd);
    case 'rappel': return pageRappel(dd);
    case 'mise_en_demeure': return pageMiseEnDemeure(dd);
    case 'attestation_fin': return pageAttestationFin(dd);
    case 'mediation': return pageMediation(dd);
    case 'echeancier': return pageEcheancier(dd);
    case 'declaration_liens': return pageDeclaration(dd);
    case 'rapport_ag': return pageRapportAG(dd);
    default: return pageDoc(`<h1>${h(TITRES[nature] ?? 'Document')}</h1><pre>${h(JSON.stringify(dd, null, 2))}</pre>`);
  }
}

/** Le document complet (pour un fichier, ou l'aperçu). */
export const htmlAvenir = (nature: string, dd: Donnees, titre?: string) =>
  htmlDocument(titre ?? `${TITRES[nature] ?? 'Document'}${dd?.numero_document ? ` ${dd.numero_document}` : ''}`, pagesDocument(nature, dd), STYLE_AVENIR);

/** Remplit l'onglet ouvert au clic (ouvrirDocument) avec le document. */
export const ecrireAvenir = (f: FenetreDoc, nature: string, dd: Donnees, titre?: string) =>
  ecrireDocument(f, titre ?? `${TITRES[nature] ?? 'Document'}${dd?.numero_document ? ` ${dd.numero_document}` : ''}`, pagesDocument(nature, dd), STYLE_AVENIR);
