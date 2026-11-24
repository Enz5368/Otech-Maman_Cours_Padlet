import { chromium } from '../word-editor/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import { unzipSync, zipSync, strToU8, strFromU8 } from '../word-editor/node_modules/fflate/esm/browser.js';

const portFinder = createServer();
await new Promise(resolve => portFinder.listen(0, '127.0.0.1', resolve));
const port = portFinder.address().port;
await new Promise(resolve => portFinder.close(resolve));
const temp = await mkdtemp(path.join(tmpdir(), 'mep-padlet-browser-'));
const password = `Test-${crypto.randomUUID()}`;
const python = spawn(process.env.PYTHON || 'python', ['tests/padlet_server.py'], {
  env: { ...process.env, PYTHONPATH: path.resolve('backend'), MEP_ENVIRONMENT: 'test', MEP_DATABASE_URL: `sqlite:///${path.join(temp, 'test.db').replaceAll('\\', '/')}`,
    MEP_USERS_ROOT: path.join(temp, 'users'), MEP_BACKUPS_ROOT: path.join(temp, 'backups'), MEP_LOGS_ROOT: path.join(temp, 'logs'),
    MEP_COOKIE_SECURE: 'false', MEP_ALLOWED_ORIGINS: JSON.stringify([`http://127.0.0.1:${port}`]),
    PADLET_TEST_PASSWORD: password, PADLET_TEST_PORT: String(port) }, stdio: ['ignore', 'ignore', 'pipe'],
});
let serverErrors = ''; python.stderr.on('data', data => { serverErrors += data; });
const origin = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage(), errors = [];
page.on('pageerror', e => errors.push(e.message));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1XcAAAAASUVORK5CYII=', 'base64');
let downloads = 0;
page.on('download', () => { downloads += 1; });
const resourceCard = title => page.locator('.padlet-post').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
async function addFile(title, name, mimeType, buffer, action = 'Ajouter un fichier') {
  await page.getByRole('button', { name: action, exact: true }).click();
  await page.getByLabel('Titre', { exact: true }).fill(title);
  await page.getByLabel('Importer le fichier').setInputFiles({ name, mimeType, buffer: Buffer.from(buffer) });
  await page.getByRole('button', { name: 'Enregistrer la ressource', exact: true }).click();
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
}
function testPdf() {
  const stream = 'BT /F1 18 Tf 50 750 Td (Ciao - Padlet PDF) Tj ET';
  const second = 'BT /F1 18 Tf 50 750 Td (Seconda pagina PDF) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    `<< /Length ${second.length} >>\nstream\n${second}\nendstream`];
  let pdf = '%PDF-1.4\n', offsets = [0];
  for (const [i, object] of objects.entries()) { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return Buffer.from(pdf + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}
async function waitServer() {
  for (let i = 0; i < 100; i++) {
    if (python.exitCode !== null) throw new Error(serverErrors);
    try { if ((await fetch(origin + '/health')).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Test server did not start: ' + serverErrors);
}
try {
  await waitServer();
  const initialSession = page.waitForResponse(response => response.url() === origin + '/api/v1/auth/me');
  await page.goto(origin);
  await initialSession;
  await page.getByLabel('Identifiant', { exact: true }).fill('padlet-browser-test');
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.getByRole('button', { name: 'Ouvrir mes cours', exact: true }).click();
  await page.evaluate(() => openLessonPage('class', 'seq', 'lesson'));
  await page.getByRole('button', { name: 'Créer un Padlet', exact: true }).click();
  await page.getByLabel('Titre', { exact: true }).fill('Italien — ressources de la semaine');
  await page.getByLabel('Disposition', { exact: true }).selectOption('horizontal');
  await page.getByLabel('Accès des élèves').selectOption('password');
  await page.getByLabel('Mot de passe (6 caractères minimum)', { exact: true }).fill('Classe-Italie-2026');
  await page.getByRole('button', { name: 'Créer le Padlet', exact: true }).click();
  await page.getByRole('button', { name: 'Ajouter un fichier', exact: true }).waitFor();
  assert.deepEqual(await page.locator('.padlet-add button').allTextContents(), ['Ajouter un fichier', 'Ajouter un lien']);
  await page.evaluate(async () => {
    const id = new URLSearchParams(location.search).get('padlet');
    await ServerAPI.request(`/padlets/${id}/posts`, { method: 'POST', body: JSON.stringify({
      type: 'text', title: 'À faire avant mardi', body: 'Lis la consigne, puis regarde les documents. <script>alert(1)</script>'
    }) });
    await Padlets.home();
  });
  await page.getByRole('heading', { name: 'À faire avant mardi', exact: true }).waitFor();
  await addFile('Image du cours', 'cours.png', 'image/png', png);
  await addFile('Audio MP3', 'ecoute.mp3', 'audio/mpeg', Buffer.concat([Buffer.from('ID3'), Buffer.alloc(40)]));
  assert.equal(await resourceCard('Audio MP3').locator('audio[controls]').count(), 1);
  await page.evaluate(() => {
    const id = new URLSearchParams(location.search).get('padlet');
    const postId = crypto.randomUUID();
    return WordDocuments.openExternal({ title: 'Nouveau document Word', external: {
      upload: file => { const data = new FormData(); data.append('upload', file); return ServerAPI.request(`/padlets/${id}/files`, { method: 'POST', body: data }); },
      save: file => ServerAPI.request(`/padlets/${id}/posts`, { method: 'POST', body: JSON.stringify({ id: postId, type: 'docx', title: file.title, file_id: file.id }) })
    }, onClose: () => Padlets.home() });
  });
  await page.waitForFunction(() => !document.querySelector('[data-word-action]').disabled);
  await page.getByLabel('Titre du document', { exact: true }).fill('Consignes Word du Padlet');
  await page.locator('[contenteditable=true]').focus(); await page.keyboard.type('Ciao, les eleves !');
  assert.equal(await page.evaluate(() => WordDocuments.hasChanges()), true);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#wordDocumentStatus').textContent === 'Document enregistré.');
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.getByRole('heading', { name: 'Consignes Word du Padlet', exact: true }).waitFor();
  const wordSource = await resourceCard('Consignes Word du Padlet').getByRole('link', { name: 'Télécharger', exact: true }).getAttribute('href');
  const originalWord = await (await context.request.get(wordSource)).body();
  await addFile('Word importé comme fichier', 'consignes.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', originalWord);
  await addFile('Fiche PDF', 'fiche.pdf', 'application/pdf', testPdf());
  await addFile('Vidéo du cours', 'clip.mp4', 'video/mp4', await readFile('uploads/demo-leonardo.mp4'));
  await addFile('Notes à lire', 'notes.txt', 'text/plain', Buffer.from('Ciao dans le fichier. <script>alert(1)</script>'));
  const pptx = zipSync(Object.fromEntries([1, 2].map(i => [`ppt/slides/slide${i}.xml`, strToU8(`<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>Diapo ${i} à lire &lt;img src=x onerror=alert(1)&gt;</a:t></a:p></p:sld>`)])));
  await addFile('PowerPoint à consulter', 'cours.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', pptx);
  const odt = zipSync({ 'content.xml': strToU8('<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><text:p>Bonjour depuis LibreOffice</text:p></office:document-content>') });
  await addFile('Document LibreOffice', 'cours.odt', 'application/vnd.oasis.opendocument.text', odt);
  await page.getByRole('button', { name: 'Ajouter un fichier', exact: true }).click();
  assert.ok((await page.getByLabel('Importer le fichier').getAttribute('accept')).includes('.m4a'));
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await addFile('Écouter le cours', 'Présentation coralie.m4a', 'audio/x-m4a', await readFile('tests/fixtures/tone.m4a'));
  await addFile('Archive du cours', 'cours.zip', 'application/zip', zipSync({ 'notes.txt': strToU8('Ciao') }));
  await page.getByRole('button', { name: 'Ajouter un lien', exact: true }).click();
  await page.getByLabel('Titre', { exact: true }).fill('Dictionnaire');
  await page.route('https://www.wordreference.com/itfr/**', route => route.fulfill({
    contentType: 'text/html', body: route.request().url().endsWith('/ciao')
      ? '<a href="/itfr/bonjour">Mot suivant</a>' : '<p>Page suivante</p>'
  }));
  await page.getByLabel('Adresse du lien', { exact: true }).fill('https://www.wordreference.com/itfr/ciao');
  await page.getByRole('button', { name: 'Enregistrer la ressource', exact: true }).click();
  await page.getByRole('heading', { name: 'Dictionnaire' }).waitFor();
  assert.equal(await resourceCard('Dictionnaire').locator('iframe').getAttribute('src'), 'https://www.wordreference.com/itfr/ciao');
  await resourceCard('Dictionnaire').locator('iframe').scrollIntoViewIfNeeded();
  const dictionary = resourceCard('Dictionnaire').frameLocator('iframe');
  await dictionary.getByRole('link', { name: 'Mot suivant' }).click();
  await dictionary.getByText('Page suivante').waitFor();
  await page.getByRole('button', { name: 'Ajouter un lien', exact: true }).click();
  await page.getByLabel('Titre', { exact: true }).fill('Vidéo YouTube');
  await page.getByLabel('Adresse du lien', { exact: true }).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await page.getByRole('button', { name: 'Enregistrer la ressource', exact: true }).click();
  await page.getByRole('heading', { name: 'Vidéo YouTube' }).waitFor();
  assert.equal(await resourceCard('Vidéo YouTube').locator('iframe').getAttribute('src'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByLabel('Disposition', { exact: true }).selectOption('vertical');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.locator('.padlet-cards.vertical').waitFor();
  await page.screenshot({ path: 'tests/visual/current-padlet-owner-vertical.png', fullPage: true });
  const first = page.locator('.padlet-post').filter({ has: page.getByRole('heading', { name: 'À faire avant mardi', exact: true }) });
  await first.getByRole('button', { name: 'Masquer', exact: true }).click();
  await first.getByRole('button', { name: 'Afficher', exact: true }).click();
  await first.getByRole('button', { name: 'Après →', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.padlet-post h2')?.textContent === 'Image du cours');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByLabel('Disposition', { exact: true }).selectOption('horizontal');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.locator('.padlet-cards.horizontal').waitFor();
  const boardId = new URL(page.url()).searchParams.get('padlet');
  const readBoard = () => page.evaluate(id => ServerAPI.request(`/padlets/${id}`), boardId);
  await page.getByRole('button', { name: 'Personnaliser', exact: true }).click();
  const appearanceDialog = page.locator('.padlet-appearance-dialog');
  await appearanceDialog.getByRole('button', { name: 'Mosaïque', exact: true }).click();
  await appearanceDialog.locator('.padlet-cards.masonry').waitFor();
  await page.screenshot({ path: 'tests/visual/current-padlet-appearance-dialog.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'tests/visual/current-padlet-appearance-dialog-mobile.png' });
  assert.equal(await appearanceDialog.evaluate(el => el.getBoundingClientRect().right <= innerWidth), true);
  await appearanceDialog.getByLabel('Nombre de lignes').selectOption('2');
  await appearanceDialog.getByLabel('Nombre de colonnes').selectOption('3');
  await appearanceDialog.getByLabel('Nombre de lignes').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'tests/visual/current-padlet-dimensions-mobile.png' });
  await appearanceDialog.getByLabel('Nombre de lignes').selectOption('0');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await appearanceDialog.getByLabel('Nombre de colonnes').selectOption('4');
  await appearanceDialog.getByRole('tab', { name: '3. Cartes', exact: true }).click();
  await appearanceDialog.getByLabel('Couleurs des cartes').selectOption('pastel');
  await appearanceDialog.locator('.padlet-cards.masonry').waitFor();
  assert.equal((await readBoard()).layout, 'horizontal', 'Live preview must not save the wall');
  await appearanceDialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await page.locator('#content .padlet-cards.horizontal').waitFor();
  await page.getByRole('button', { name: 'Personnaliser', exact: true }).click();
  await appearanceDialog.getByRole('button', { name: 'Colonnes', exact: true }).click();
  await appearanceDialog.getByLabel('Nom de la colonne 1', { exact: true }).fill('À écouter');
  await appearanceDialog.getByLabel('Nom de la colonne 2', { exact: true }).fill('Documents');
  await appearanceDialog.getByRole('button', { name: 'Enregistrer l’apparence', exact: true }).click();
  await page.locator('#content .padlet-cards.columns').waitFor();
  await resourceCard('Écouter le cours').getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByLabel('Colonne', { exact: true }).selectOption({ label: 'Documents' });
  await page.getByLabel('Couleur de cette carte', { exact: true }).selectOption('sky');
  await page.getByRole('button', { name: 'Enregistrer la ressource', exact: true }).click();
  const documentsColumn = page.locator('#content .padlet-column').filter({ has: page.getByRole('heading', { name: 'Documents', exact: true }) });
  await documentsColumn.getByRole('heading', { name: 'Écouter le cours', exact: true }).waitFor();
  const firstColumn = page.locator('#content .padlet-column').first();
  await resourceCard('Écouter le cours').dragTo(firstColumn.locator(':scope > .row'), { sourcePosition: { x: 5, y: 5 }, targetPosition: { x: 12, y: 12 } });
  await firstColumn.getByRole('heading', { name: 'Écouter le cours', exact: true }).waitFor();
  const background = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 700;
    const context = canvas.getContext('2d'), gradient = context.createLinearGradient(0, 0, 1000, 700);
    gradient.addColorStop(0, '#bfdcda'); gradient.addColorStop(.5, '#7eaaa5'); gradient.addColorStop(1, '#355c6c');
    context.fillStyle = gradient; context.fillRect(0, 0, 1000, 700);
    context.fillStyle = '#ffffff22';
    for (let x = -400; x < 1200; x += 170) { context.beginPath(); context.arc(x, 620, 260, 0, Math.PI * 2); context.fill(); }
    return canvas.toDataURL('image/png').split(',')[1];
  }), 'base64');
  await page.getByRole('button', { name: 'Personnaliser', exact: true }).click();
  await appearanceDialog.getByRole('button', { name: 'Grille', exact: true }).click();
  await appearanceDialog.getByLabel('Nombre de colonnes').selectOption('4');
  await appearanceDialog.getByLabel('Taille des cartes').selectOption('small');
  await appearanceDialog.getByLabel('Espacement', { exact: true }).selectOption('compact');
  await appearanceDialog.getByRole('tab', { name: '3. Cartes', exact: true }).click();
  await appearanceDialog.getByLabel('Police', { exact: true }).selectOption('sans');
  await appearanceDialog.getByLabel('Couleurs des cartes').selectOption('pastel');
  await appearanceDialog.getByRole('tab', { name: '2. Fond', exact: true }).click();
  await appearanceDialog.getByLabel('Type de fond', { exact: true }).selectOption('photo');
  await appearanceDialog.getByLabel('Importer ma photo de fond').setInputFiles({ name: 'mon-fond.png', mimeType: 'image/png', buffer: background });
  assert.ok(await appearanceDialog.locator('.has-photo').evaluate(el => el.style.backgroundImage.includes('blob:')));
  await appearanceDialog.getByRole('button', { name: 'Enregistrer l’apparence', exact: true }).click();
  await page.locator('#content .padlet-cards.grid').waitFor();
  const customized = await readBoard();
  assert.equal(customized.appearance.font, 'sans');
  const privateBackground = new URL(customized.background_url, origin).href;
  assert.deepEqual(await (await context.request.get(privateBackground)).body(), background);
  await page.reload();
  await page.locator('#content .padlet-cards.grid').waitFor();
  assert.equal(await page.locator('#content .padlet-cards.grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 4);
  await page.getByLabel('Rechercher dans ce Padlet', { exact: true }).fill('ecouter');
  assert.equal(await page.locator('#content .padlet-post:visible').count(), 1);
  await page.getByLabel('Rechercher dans ce Padlet', { exact: true }).fill('');
  // Each layout keeps independent dimensions. All documents remain reachable across pages.
  const expectedIds = new Set((await readBoard()).posts.filter(post => !post.is_deleted).map(post => post.id));
  for (const [label, key, count] of [['Grille', 'grid', 3], ['Mosaïque', 'masonry', 2], ['Fil vertical', 'vertical', 2], ['Mur horizontal', 'horizontal', 3], ['Colonnes', 'columns', 3]]) {
    await page.getByRole('button', { name: 'Personnaliser', exact: true }).click();
    await appearanceDialog.getByRole('button', { name: label, exact: true }).click();
    await appearanceDialog.getByLabel('Nombre de colonnes').selectOption(String(count));
    await appearanceDialog.getByLabel('Nombre de lignes').selectOption('2');
    const oldWall = await page.locator('#content .padlet-cards').elementHandle();
    await appearanceDialog.getByRole('button', { name: 'Enregistrer l’apparence', exact: true }).click();
    await page.waitForFunction(el => !el.isConnected, oldWall);
    await page.locator(`#content .padlet-cards.${key}`).waitFor();
    assert.deepEqual((await readBoard()).appearance.layout_settings[key], { columns: count, rows: 2 });
    const reached = new Set(), pager = page.locator('#content .padlet-pagination');
    for (let i = 0; i < 20; i++) {
      for (const id of await page.locator('#content .padlet-post:visible').evaluateAll(cards => cards.map(card => card.dataset.postId))) reached.add(id);
      if (await pager.getByRole('button', { name: 'Page suivante', exact: true }).isDisabled()) break;
      await pager.getByRole('button', { name: 'Page suivante', exact: true }).click();
    }
    assert.deepEqual(reached, expectedIds, `${label}: every document must be reachable`);
    await page.getByLabel('Rechercher dans ce Padlet', { exact: true }).fill('ecouter');
    assert.equal(await page.locator('#content .padlet-post:visible').count(), 1);
    await page.getByLabel('Rechercher dans ce Padlet', { exact: true }).fill('');
    await page.screenshot({ path: `tests/visual/current-padlet-paged-${key}.png` });
  }
  await page.reload();
  await page.getByRole('button', { name: 'Personnaliser', exact: true }).click();
  for (const [label, count] of [['Grille', 3], ['Mosaïque', 2], ['Fil vertical', 2], ['Mur horizontal', 3], ['Colonnes', 3]]) {
    await appearanceDialog.getByRole('button', { name: label, exact: true }).click();
    assert.equal(await appearanceDialog.getByLabel('Nombre de colonnes').inputValue(), String(count));
    assert.equal(await appearanceDialog.getByLabel('Nombre de lignes').inputValue(), '2');
  }
  await appearanceDialog.getByRole('button', { name: 'Mosaïque', exact: true }).click();
  await appearanceDialog.getByLabel('Nombre de colonnes').selectOption('4');
  await appearanceDialog.getByLabel('Nombre de lignes').selectOption('0');
  const oldPagedWall = await page.locator('#content .padlet-cards').elementHandle();
  await appearanceDialog.getByRole('button', { name: 'Enregistrer l’apparence', exact: true }).click();
  await page.waitForFunction(el => !el.isConnected, oldPagedWall);
  await page.locator('#content .padlet-cards.masonry').waitFor();
  await page.screenshot({ path: 'tests/visual/current-padlet-customized-owner.png', fullPage: true });
  await page.getByRole('button', { name: 'Publier', exact: true }).click();
  await page.getByRole('button', { name: 'Dépublier', exact: true }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Consignes Word du Padlet', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Partager', exact: true }).click();
  const shared = await page.getByLabel('Lien à partager').inputValue();
  await page.getByRole('button', { name: 'Copier le lien', exact: true }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), shared);
  await page.getByRole('button', { name: 'Ouvrir', exact: true }).click();
  await page.getByRole('heading', { name: 'Votre Padlet est protégé' }).waitFor();
  assert.equal(context.pages().length, 1);
  // Remove the teacher session: only the visitor grant must authorize the public page and files.
  await context.clearCookies();
  const publicBackground = `${origin}/api/v1/public/padlets/${new URL(shared).pathname.split('/').pop()}/background`;
  assert.equal((await context.request.get(publicBackground)).status(), 401);
  await page.getByLabel('Mot de passe du Padlet').fill('mauvais');
  await page.getByRole('button', { name: 'Accéder au Padlet' }).click();
  await page.getByRole('alert').filter({ hasText: 'Lien ou mot de passe incorrect.' }).waitFor();
  await page.getByLabel('Mot de passe du Padlet').fill('Classe-Italie-2026');
  await page.getByRole('button', { name: 'Accéder au Padlet' }).click();
  await page.getByRole('heading', { name: 'Italien — ressources de la semaine' }).waitFor();
  assert.equal(await page.locator('.padlet-post').count(), 14);
  assert.deepEqual(await (await context.request.get(publicBackground)).body(), background);
  assert.equal((await context.request.get(privateBackground)).status(), 401);
  assert.equal(await page.locator('.padlet-cards.masonry').evaluate(el => getComputedStyle(el).columnCount), '4');
  assert.equal(await page.locator('.padlet-text script').count(), 0);
  await page.waitForFunction(() => {
    const image = document.querySelector('.padlet-post img'); return image?.complete && image.naturalWidth > 0;
  });
  assert.equal(await page.getByRole('button', { name: 'Modifier', exact: true }).count(), 0);
  await page.waitForFunction(() => document.querySelector('.padlet-post video').readyState >= 1);
  assert.equal(await resourceCard('Dictionnaire').getByRole('link', { name: 'Ouvrir le lien dans un nouvel onglet', exact: true }).getAttribute('href'), 'https://www.wordreference.com/itfr/ciao');
  assert.equal(await resourceCard('Vidéo YouTube').locator('iframe').getAttribute('src'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  const audioPlayer = resourceCard('Écouter le cours').locator('audio');
  await page.waitForFunction(() => document.querySelector('audio[aria-label="Écouter le cours"]')?.readyState >= 2);
  await audioPlayer.evaluate(audio => audio.play());
  await page.waitForFunction(() => document.querySelector('audio[aria-label="Écouter le cours"]').currentTime > .05);
  await audioPlayer.evaluate(audio => audio.pause());
  await page.getByRole('button', { name: 'Ouvrir le PDF', exact: true }).click();
  await page.locator('.padlet-pdf-dialog canvas[data-rendered=true]').waitFor();
  assert.ok(await page.locator('.padlet-pdf-dialog canvas').evaluate(canvas =>
    canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 < 3 && value < 180)));
  await page.getByText('Page 1 sur 2', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Agrandir le PDF' }).click();
  await page.locator('.padlet-pdf-dialog canvas[data-rendered=true]').waitFor();
  await page.getByRole('button', { name: 'Suivante', exact: true }).click();
  await page.getByText('Page 2 sur 2', { exact: true }).waitFor();
  await page.getByText('Lire le texte de cette page', { exact: true }).click();
  await page.getByText('Seconda pagina PDF', { exact: true }).waitFor();
  await page.screenshot({ path: 'tests/visual/current-padlet-pdf-preview.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'tests/visual/current-padlet-pdf-mobile.png' });
  assert.equal(await page.locator('.padlet-pdf-dialog').evaluate(el => el.getBoundingClientRect().right <= innerWidth), true);
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const [title, text] of [['Notes à lire', 'Ciao dans le fichier. <script>alert(1)</script>'],
    ['Document LibreOffice', 'Bonjour depuis LibreOffice'], ['Archive du cours', 'notes.txt']]) {
    const open = resourceCard(title).getByRole('button', { name: 'Voir le fichier', exact: true });
    await open.scrollIntoViewIfNeeded();
    const before = await page.locator('.padlet-cards').evaluate(el => el.scrollLeft);
    await open.click();
    await page.locator('.padlet-file-content').getByText(text, { exact: false }).waitFor();
    assert.equal(await page.locator('.padlet-file-content script').count(), 0);
    await page.getByRole('button', { name: 'Fermer', exact: true }).click();
    assert.ok(Math.abs(await page.locator('.padlet-cards').evaluate(el => el.scrollLeft) - before) < 2, 'Closing a preview must keep the wall position');
  }
  await resourceCard('PowerPoint à consulter').getByRole('button', { name: 'Voir le fichier', exact: true }).click();
  await page.locator('.pptx-preview-slide:visible').getByText('Diapo 1 à lire', { exact: false }).waitFor();
  assert.equal(await page.locator('.padlet-file-content img').count(), 0);
  await page.getByRole('button', { name: 'Suivante', exact: true }).click();
  await page.locator('.pptx-preview-slide:visible').getByText('Diapo 2 à lire', { exact: false }).waitFor();
  await page.screenshot({ path: 'tests/visual/current-padlet-file-preview.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator('.padlet-file-dialog').evaluate(el => el.getBoundingClientRect().right <= innerWidth), true);
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await resourceCard('Word importé comme fichier').getByRole('button', { name: 'Ouvrir le Word', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('[data-word-action]').disabled);
  await page.locator('.word-document-shell').getByText('Ciao, les eleves !', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  assert.equal(downloads, 0, 'Reading resources must never start a download');
  assert.equal(context.pages().length, 1);
  const imageUrl = await page.locator('.padlet-post img').getAttribute('src');
  assert.equal((await context.request.get(imageUrl, { headers: { Range: 'bytes=0-7' } })).status(), 206);
  await resourceCard('Consignes Word du Padlet').getByRole('button', { name: 'Ouvrir le Word', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('[data-word-action]').disabled);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger .docx' }).click();
  const downloaded = await downloadPromise;
  const bytes = await readFile(await downloaded.path());
  assert.ok(strFromU8(unzipSync(bytes)['word/document.xml']).includes('Ciao, les eleves !'));
  await page.getByRole('button', { name: 'Présenter', exact: true }).click();
  await page.locator('.word-presentation .docx-page-content').waitFor();
  await page.getByRole('button', { name: 'Quitter la présentation' }).click();
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.reload();
  await page.getByRole('heading', { name: 'Italien — ressources de la semaine' }).waitFor();
  await mkdir('tests/visual', { recursive: true });
  await page.screenshot({ path: 'tests/visual/current-padlet-desktop.png', fullPage: true });
  await page.screenshot({ path: 'tests/visual/current-padlet-customized-public.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await page.locator('.padlet-cards.masonry').evaluate(el => getComputedStyle(el).columnCount), '1');
  await page.screenshot({ path: 'tests/visual/current-padlet-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Quitter', exact: true }).click();
  await page.getByRole('button', { name: 'Se connecter', exact: true }).waitFor();
  assert.equal((await context.request.get(imageUrl)).status(), 401);
  assert.equal((await context.request.get(publicBackground)).status(), 401);
  await page.getByRole('button', { name: 'Ouvrir un Padlet', exact: true }).click();
  await page.getByLabel('Lien ou nom du Padlet', { exact: true }).fill(shared);
  await page.getByRole('button', { name: 'Ouvrir le Padlet', exact: true }).click();
  await page.getByRole('heading', { name: 'Votre Padlet est protégé' }).waitFor();
  assert.equal(context.pages().length, 1);
  assert.deepEqual(errors, []);
  console.log('Padlet real API/browser: independent rows/columns for all five layouts, pagination reaches all documents, search across pages, beginner guidance/mobile controls, custom layouts, live preview without auto-save, photo background, column drag/drop, card colors, theme persistence/search, generic file previews, PDF pages/zoom, no automatic downloads, scroll preservation, lesson creation, password, image, native Word save/reopen/download/present, publish, anonymous access, XSS, grant persistence/revocation and mobile passed.');
} catch (error) {
  await page.screenshot({ path: 'tests/visual/current-padlet-error.png', fullPage: true });
  console.error(await page.locator('body').innerText());
  console.error('Browser errors:', errors);
  throw error;
} finally {
  await browser.close(); python.kill();
}
