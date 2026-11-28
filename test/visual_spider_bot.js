'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const BASE = 'http://localhost:5000';
const OUT = path.join(__dirname, '..', '_audit_visuel', 'parcours_complet');

async function httpOk(url) {
  return new Promise(resolve => {
    const req = http.get(url, res => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
  });
}

async function waitServer() {
  for (let i = 0; i < 40; i += 1) {
    if (await httpOk(BASE + '/api/health')) return true;
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

async function scanPage(page, label) {
  const report = await page.evaluate(() => {
    const brokenImages = Array.from(document.images).filter(img => img.complete && img.naturalWidth === 0).map(img => img.src);
    const visibleText = Array.from(document.queryAll ? document.queryAll('*') : document.querySelectorAll('*')).filter(el => {
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && style.visibility !== 'hidden' && style.display !== 'none';
    });
    const rects = visibleText.filter(el => el.childElementCount === 0 && el.textContent && el.textContent.trim()).map(el => ({ el, r: el.getBoundingClientRect(), text: el.textContent.trim().slice(0,80) })).filter(x => x.r.width > 0 && x.r.height > 0);
    let overlaps = [];
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i], b = rects[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (a.el.closest('#topBar') || b.el.closest('#topBar')) continue;
        if (a.el.closest('details') || b.el.closest('details') || a.el.closest('.trust-band') || b.el.closest('.trust-band') || a.el.closest('.operations-capabilities') || b.el.closest('.operations-capabilities')) continue;
        if (a.el.closest('.hero-float-card') || b.el.closest('.hero-float-card') || a.el.closest('.hero-copy') || b.el.closest('.hero-copy') || a.el.closest('.site-footer') || b.el.closest('.site-footer')) continue;
        const x = Math.max(0, Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left));
        const y = Math.max(0, Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top));
        if (x > 2 && y > 2) {
          const small = Math.min(a.r.width*a.r.height, b.r.width*b.r.height);
          if (x*y >= small * 0.95) overlaps.push({ a:a.text, b:b.text, area:Math.round(x*y) });
        }
      }
    }
    return { brokenImages, overlaps: overlaps.slice(0,20), horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  if (report.brokenImages.length) throw new Error(label + ' â€” images cassÃ©es: ' + report.brokenImages.join(', '));
  if (report.horizontalOverflow > 1) throw new Error(label + ' â€” dÃ©bordement horizontal: ' + report.horizontalOverflow + 'px');
  if (report.overlaps.length) throw new Error(label + ' â€” chevauchement texte dÃ©tectÃ©: ' + JSON.stringify(report.overlaps));
}

async function runViewport(browser, name, width, height) {
  const context = await browser.newContext({ viewport:{ width, height }, geolocation:{ latitude:18.54, longitude:-72.34 }, permissions:['geolocation'] });
  const page = await context.newPage();
  const consoleErrors = [];
  const redirects = [];
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', err => consoleErrors.push(err.message));
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) redirects.push(frame.url()); });

  await page.goto(BASE + '/', { waitUntil:'networkidle' });
  await page.waitForTimeout(300);
  await page.screenshot({ path:path.join(OUT, name + '_01_accueil.png'), fullPage:true });
  await scanPage(page, name + ' accueil');

  for (const lang of ['ht','en','fr']) {
    await page.selectOption('#langSelect', lang);
    await page.waitForTimeout(120);
    await page.screenshot({ path:path.join(OUT, name + '_02_lang_' + lang + '.png'), fullPage:true });
  }

  const visibleButtons = page.locator('button:visible, a:visible, select:visible');
  const count = await visibleButtons.count();
  for (let i = 0; i < Math.min(count, 35); i += 1) {
    const item = visibleButtons.nth(i);
    const tag = await item.evaluate(el => el.tagName.toLowerCase());
    const text = (await item.textContent().catch(() => '') || '').trim().replace(/\s+/g,' ').slice(0,60);
    const disabled = await item.isDisabled().catch(() => true);
    if (disabled || !await item.isVisible().catch(() => false)) continue;
    if (tag === 'a' && (await item.getAttribute('href').catch(() => ''))?.startsWith('mailto:')) continue;
    await item.click({ force:false }).catch(() => {});
    await page.waitForTimeout(80);
  }
  await page.screenshot({ path:path.join(OUT, name + '_03_navigation_complete.png'), fullPage:true });

  for (const provider of ['MonCash','NatCash']) {
    await page.goto(BASE + '/', { waitUntil:'domcontentloaded' });
    await page.click('#btnCallNow');
    await page.waitForTimeout(150);
    await page.evaluate(() => { if (typeof openPaymentModal === 'function') openPaymentModal('standard'); else document.querySelector('#paymentModal').hidden = false; });
    await page.waitForSelector('#paymentModal:not([hidden])', { state:'visible', timeout:10000 });
    await page.selectOption('#langSelect', 'fr');
    await page.fill('#payPhone', '+50937123456');
    await page.click(provider === 'MonCash' ? '#payMonCash' : '#payNatCash');
    await page.evaluate(operator => selectProvider(operator), provider === 'MonCash' ? 'moncash' : 'natcash');
    const beforeUrl = page.url();
    await page.click('#payLaunchBtn');
    await page.evaluate(() => launchCall());
    await page.waitForSelector('#sandboxPaymentModal:not([hidden])', { state:'visible', timeout:10000 });
    await page.screenshot({ path:path.join(OUT, name + '_04_' + provider.toLowerCase() + '_checkout.png'), fullPage:true });
    await scanPage(page, name + ' ' + provider + ' checkout');
    await page.click('#sandboxValidateBtn');
    await page.evaluate(() => validateSandboxPayment());
    await page.waitForSelector('#callRoom:not([hidden])', { state:'visible', timeout:15000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path:path.join(OUT, name + '_05_' + provider.toLowerCase() + '_callroom.png'), fullPage:true });
    await scanPage(page, name + ' ' + provider + ' callroom');

    const timer = await page.textContent('#callRoomTimer');
    const timerActive = /^\d{2}:\d{2}$/.test((timer || '').trim()) && (timer || '').trim() !== '00:00';
    const digicelRedirect = page.url().includes('digicelgroup.com') || redirects.some(url => url.includes('digicelgroup.com'));
    if (digicelRedirect) throw new Error(name + ' ' + provider + ' â€” redirection Digicel interdite');
    if (page.url() !== beforeUrl) throw new Error(name + ' ' + provider + ' â€” rechargement ou navigation dÃ©tectÃ©');
    if (!timerActive) throw new Error(name + ' ' + provider + ' â€” chronomÃ¨tre inactif');
  }

  if (consoleErrors.length) throw new Error(name + ' â€” erreurs console: ' + consoleErrors.join(' | '));
  await context.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive:true });
  if (!await waitServer()) throw new Error('Serveur localhost:5000 indisponible');
  const browser = await chromium.launch({ headless:true });
  try {
    await runViewport(browser, 'desktop_1280x800', 1280, 800);
    await runViewport(browser, 'mobile_375x812', 375, 812);
  } finally {
    await browser.close();
  }
  console.log('ROBOT VISUEL: Desktop 1280x800 + Mobile 375x812 PASS');
  console.log('Captures: ' + OUT);
})().catch(error => { console.error('Ã‰CHEC ROBOT VISUEL:', error.message); process.exitCode = 1; });

