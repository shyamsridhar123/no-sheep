import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import catalog from '../anti-slop-catalog.json' with { type: 'json' };
import { checkFilters, checkRule } from './rules.js';

async function checkTab(page, id) {
  const selected = page.getByRole('tab', {selected: true});
  await expect(selected).toHaveId(`nav-${id}`);
  await expect(selected).toBeFocused();
  await expect(selected).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('[role="tabpanel"]:visible')).toHaveId(`panel-${id}`);
}

for (const width of [320, 1280]) {
  test(`offline navigation ${width}`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.context().setOffline(true);
    await page.goto(pathToFileURL('anti-slop-explorer.html').href);
    if (width === 1280) await page.locator('body').evaluate(el => el.style.zoom='200%');
    await page.keyboard.press('Tab');
    await checkTab(page, 'framework');
    for (let i=0; i<5; i++) await page.keyboard.press('Tab');
    await expect(page.locator('#ns-search')).toBeFocused();
    await checkFilters(page, 'solid');
    const pick = page.locator('#ns-rule');
    for (const rule of catalog.framework.rules) {
      await pick.selectOption(rule.id);
      await checkRule(page.locator('#ns-detail'), rule);
    }
    await expect(pick).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#ns-detail button').first()).toBeFocused();
    await page.keyboard.press('Enter');
    const id = catalog.framework.rules.at(-1).patternIds[0];
    await expect(page.locator('#pattern-detail')).toContainText(catalog.patterns.find(p=>p.id===id).symptom);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await checkTab(page, 'patterns');
    await page.keyboard.press('End');
    await checkTab(page, 'inventory');
    await expect(page.locator('#inventory-detail a').first()).toHaveAttribute('href', /^https:/);
    await expect(page.locator('#inventory-groups button').count()).resolves.toBeGreaterThan(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.keyboard.press('Home');
    await checkTab(page, 'framework');
    await page.keyboard.press('ArrowLeft');
    await checkTab(page, 'inventory');
    await page.keyboard.press('ArrowRight');
    await checkTab(page, 'framework');
  });
}
