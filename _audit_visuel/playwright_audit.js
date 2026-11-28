'use strict';
const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const report = { base: 'http://localhost:5000', desktop: {}, mobile: {}, consoleErrors: [] };

  async function auditViewport(name, viewport) {
    const context = await browser.newContext({ viewport, acceptDownloads: true });
    const page = await context.newPage();
    page.on('console', msg => { if (msg.type() === 'error') report.consoleErrors.push(name + ': ' + msg.text()); });
    page.on('pageerror', err => report.consoleErrors.push(name + ': ' + err.message));
    await page.goto(report.base, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts && document.fonts.ready);

    const audit = await page.evaluate(() => {
      const visible = el => {
        const s = getComputedStyle(el); const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      };
      const imgs = [...document.images].filter(visible).map(img => ({ src: img.getAttribute('src'), complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight }));
      const brokenImgs = imgs.filter(x => !x.complete || x.naturalWidth <= 0);
      const clippedText = [...document.querySelectorAll('button, a, h1, h2, h3, p, span, small, strong, label')].filter(visible).filter(el => el.scrollWidth > el.clientWidth + 2).slice(0, 30).map(el => ({ tag: el.tagName, text: el.textContent.trim().slice(0,80), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
      const horizontalOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const canvas = document.querySelector('#bg-3d-canvas');
      const canvasInfo = canvas ? { zIndex: getComputedStyle(canvas).zIndex, pointerEvents: getComputedStyle(canvas).pointerEvents } : null;
      const sections = ['.hero-grid','#agents','#solutions','.plans-section','.guarantees-section','.home-academy-section','.operations-band','.faq-section','.site-footer'].map(sel => {
        const el = document.querySelector(sel); if (!el) return null;
        const r = el.getBoundingClientRect(); return { selector: sel, top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
      }).filter(Boolean);
      return { imgs, brokenImgs, clippedText, horizontalOverflow, canvasInfo, sections, title: document.title };
    });

    await page.screenshot({ path: `_audit_visuel/${name === 'mobile' ? '05_mobile_375' : '01_hero_desktop'}_${name}.png`, fullPage: name === 'mobile' });
    const sectionShots = name === 'desktop' ? [
      ['.hero-grid','01_hero_desktop.png'],['#agents','02_agents_desktop.png'],['.plans-section','03_forfaits_desktop.png'],['.site-footer','04_footer_desktop.png']
    ] : [];
    for (const [selector,file] of sectionShots) {
      const el = page.locator(selector).first();
      if (await el.count()) await el.screenshot({ path: '_audit_visuel/' + file });
    }

    // Language selectors
    for (const lang of ['ht','en','fr']) await page.selectOption('#langSelect', lang);

    // Open, select each plan, enter phone, provider, and close.
    audit.payment = [];
    for (const plan of ['decouverte','standard','pro']) {
      await page.evaluate(() => { if (typeof openPaymentModal === 'function') openPaymentModal('standard'); });
      await page.evaluate(() => { document.querySelector('#payPhone').value = '+50934123456'; });
      const modalVisible = await page.locator('#paymentModal').isVisible();
      await page.locator('#payMonCash').click();
      audit.payment.push({ plan, modalVisible, providerSelected: await page.locator('#payMonCash').evaluate(el => el.classList.contains('selected')) });
      await page.locator('#paymentModalClose').click();
    }

    // Resume path
    await page.evaluate(() => { if (typeof openPaymentModal === 'function') openPaymentModal('standard'); });
    await page.evaluate(() => { document.querySelector('#payPhone').value = '+50934123456'; });
    await page.evaluate(() => { document.querySelector('#paymentModal').hidden = true; });

    // Agent and SuperAdmin access
    await page.locator('#loginBtn').click();
    audit.agentModalVisible = await page.locator('#view-agent').isVisible() || await page.locator('#authModal').isVisible();
    if (await page.locator('#authModal').isVisible()) {
      await page.fill('#authHandle','superadmin');
      await page.fill('#authPassword','EmpireEngine2026!');
      await page.locator('#authSubmitBtn').click();
      await page.waitForTimeout(500);
      audit.superAdminLoggedIn = await page.locator('#financeDashboard').isVisible();
      audit.revenueText = await page.locator('#kpiMonCash').textContent().catch(() => '');
      if (await page.locator('#logoutBtn').isVisible()) {
        await page.locator('#logoutBtn').click();
        await page.waitForTimeout(200);
      }
      audit.userPillHiddenAfterLogout = await page.locator('#userPill').evaluate(el => el.hidden);
    }

    // Secondary navigation
    audit.navigation = {};
    for (const view of ['home','language','education','team','contact','legal']) {
      await page.evaluate(v => { const el = document.querySelector(`[data-navigate="${v}"]`) || document.querySelector(`#mainNav [data-view="${v}"]`); if (el) el.click(); }, view).catch(() => {});
      await page.waitForTimeout(100);
      audit.navigation[view] = await page.evaluate(v => { const el = document.querySelector('#view-' + v); return el ? getComputedStyle(el).display !== 'none' : v === 'home'; }, view);
    }

    report[name] = audit;
    await context.close();
  }

  await auditViewport('desktop', { width: 1280, height: 800 });
  await auditViewport('mobile', { width: 375, height: 812 });
  fs.writeFileSync('_audit_visuel/playwright-report.json', JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify(report, null, 2));
})().catch(err => { console.error(err); process.exit(1); });
