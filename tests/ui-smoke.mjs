import { chromium } from "../word-editor/node_modules/playwright/index.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  const file = path.resolve(root, `.${pathname}`);
  if (!file.startsWith(root + path.sep)) return response.writeHead(403).end();
  try {
    const contentTypes = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
    response.setHeader("Content-Type", contentTypes[path.extname(file)] || "application/octet-stream");
    response.end(await readFile(file));
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.getByRole("button", { name: "Voir l'exemple gratuit" }).click();
  await page.waitForFunction(() => document.querySelector("#appPage").hidden === false);
  // The demo starts its guided tour after rendering the welcome screen.
  // Finish that transition before testing manual navigation.
  await page.getByRole("button", { name: "Passer le tutoriel", exact: true }).click();
  const labels = await page.locator('.sidebar .nav-button[data-view]').allTextContents();
  if (!labels.includes("Accueil") || !labels.includes("Mes cours") || labels.includes("Cours par niveau à projeter")) {
    throw new Error(`Navigation UX invalide: ${labels.join(" | ")}`);
  }
  for (const label of ["Ouvrir mes cours", "Créer un cours", "Présenter un cours"]) {
    if (await page.getByRole("button", { name: label, exact: true }).count() !== 1) throw new Error(`Accueil incomplet: ${label}`);
  }
  await page.screenshot({ path: "tests/visual/home.png", fullPage: true });
  await page.getByRole("button", { name: "Ouvrir mes cours", exact: true }).click();
  await page.waitForSelector(".welcome-strip");
  if (!(await page.locator(".welcome-strip").innerText()).includes("Choisissez une classe")) throw new Error("Parcours Mes cours incomplet");
  await page.locator('.sidebar [data-view="timer"]').click();
  await page.locator('#timerFace').waitFor();
  if (await page.locator('#studentWheel').count()) throw new Error("Le chrono doit avoir sa propre page");
  await page.getByLabel('Minutes', { exact: true }).fill('2');
  await page.getByLabel('Minutes', { exact: true }).press('Tab');
  await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#timerDisplay').textContent !== '02:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const pausedTime = await page.locator('#timerDisplay').textContent();
  await page.locator('.sidebar [data-view="wheel"]').click();
  await page.locator('#studentWheel').waitFor();
  if (await page.locator('#timerFace').count()) throw new Error("La roue doit avoir sa propre page");
  await page.getByRole('button', { name: 'Lancer la roue', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('#studentWheel').classList.contains('spinning'));
  if (!(await page.locator('.sidebar [data-view="wheel"]').getAttribute('class')).includes('active')) throw new Error("La roue doit rester sélectionnée après tirage");
  await page.locator('.sidebar [data-view="timer"]').click();
  if (await page.locator('#timerDisplay').textContent() !== pausedTime) throw new Error("Le chrono doit conserver son temps entre les pages");
  await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click();
  if (await page.locator('#timerDisplay').textContent() !== '02:00') throw new Error("La réinitialisation doit conserver la durée choisie");
  if (page.context().pages().length !== 1) throw new Error("Les outils doivent rester dans le même onglet");
  if (errors.length) throw new Error(`Erreurs page: ${errors.join("; ")}`);
  console.log("UI accueil, Mes cours, Chrono/Roue séparés, tirage et conservation du chrono dans le même onglet OK");
} finally {
  await browser.close();
  server.close();
}
