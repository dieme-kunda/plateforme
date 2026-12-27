// Génère public/img/partage-maison-1200x630.jpg à partir de outils/partage-maison.html (JPG : WhatsApp n'affiche pas le WebP).
// Usage : node outils/generer-partage.cjs [chemin de Chrome]   (playwright-core ou puppeteer-core requis)
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch { ({ chromium } = require('/opt/npm-tools/node_modules/playwright-core')); }
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2] || '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto('file://' + path.join(__dirname, 'partage-maison.html'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(__dirname, '..', 'public', 'img', 'partage-maison-1200x630.jpg'), type: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  await browser.close();
  console.log('public/img/partage-maison-1200x630.jpg');
})();
