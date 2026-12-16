import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import catalog from '../anti-slop-catalog.json' with { type: 'json' };
import { checkFilters, checkRule } from './rules.js';

for (const width of [320, 1280]) {
  test(`offline navigation ${width}`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.context().setOffline(true);
    await page.goto(pathToFileURL('anti-slop-explorer.html').href);
    if (width === 1280) await page.locator('body').evaluate(el => el.style.zoom='200%');
    await checkFilters(page);
    const pick = page.locator('#ns-rule');
    for (const rule of catalog.framework.rules) {
      await pick.selectOption(rule.id);
      await checkRule(page.locator('#ns-detail'), rule);
    }
    await page.locator('#ns-detail button').first().click();
    await expect(page.locator('#nav-patterns')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.locator('#nav-inventory')).toBeFocused();
    await expect(page.locator('#nav-inventory')).toHaveAttribute('aria-selected','true');
    await expect(page.locator('#panel-inventory')).toBeVisible();
    await expect(page.locator('#panel-patterns')).toBeHidden();
    await expect(page.locator('#inventory-detail a').first()).toHaveAttribute('href', /^https:/);
    await expect(page.locator('#inventory-groups button').count()).resolves.toBeGreaterThan(1);
    await expect(page.locator('#nav-inventory')).toHaveCSS('outline-style','solid');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.keyboard.press('Home');
    await expect(page.locator('#nav-framework')).toBeFocused();
    await expect(page.locator('#nav-framework')).toHaveAttribute('aria-selected','true');
    await expect(page.locator('#panel-framework')).toBeVisible();
    await expect(page.locator('#panel-inventory')).toBeHidden();
  });
}
