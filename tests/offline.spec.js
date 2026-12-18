import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import catalog from '../anti-slop-catalog.json' with { type: 'json' };
import { checkFilters, checkRule } from './rules.js';

async function openExplorer(page, width) {
  await page.setViewportSize({width,height:800});
  await page.context().setOffline(true);
  await page.goto(pathToFileURL('anti-slop-explorer.html').href);
  if (width === 1280) await page.locator('body').evaluate(el => el.style.zoom='200%');
}

async function checkTab(page, id) {
  const selected = page.getByRole('tab', {selected: true});
  await expect(selected).toHaveId(`nav-${id}`);
  await expect(selected).toBeFocused();
  await expect(selected).toHaveJSProperty('tabIndex', 0);
  await expect(page.locator('[role="tab"]:not([tabindex="-1"])')).toHaveId(`nav-${id}`);
  await expect(selected).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('[role="tabpanel"]:visible')).toHaveId(`panel-${id}`);
}

async function checkPanelEntry(page, id, firstControl) {
  await page.keyboard.press('Tab');
  await expect(firstControl).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await checkTab(page, id);
}

for (const width of [320, 1280]) {
  test(`offline keyboard family ${width}`, async ({page}) => {
    await openExplorer(page, width);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await checkFilters(page, 'solid');
  });

  test(`offline navigation ${width}`, async ({page}) => {
    await openExplorer(page, width);
    await expect(page.getByText('Experimental — comparative effectiveness unverified.', {exact:true})).toBeVisible();
    await page.keyboard.press('Tab');
    await checkTab(page, 'framework');
    await checkPanelEntry(page, 'framework', page.locator('#ns-search'));
    const pick = page.locator('#ns-rule');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await expect(pick).toBeFocused();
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
    await checkPanelEntry(page, 'patterns', page.locator('#matrix button').first());
    await page.keyboard.press('ArrowRight');
    await checkTab(page, 'repos');
    await checkPanelEntry(page, 'repos', page.locator('#group-pick'));
    await page.keyboard.press('End');
    await checkTab(page, 'inventory');
    await expect(page.locator('#inventory-detail a').first()).toHaveAttribute('href', /^https:/);
    await expect(page.locator('#inventory-groups button').count()).resolves.toBeGreaterThan(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await checkPanelEntry(page, 'inventory', page.locator('#inventory-groups button').first());
    await page.keyboard.press('Home');
    await checkTab(page, 'framework');
    await page.keyboard.press('ArrowLeft');
    await checkTab(page, 'inventory');
    await page.keyboard.press('ArrowRight');
    await checkTab(page, 'framework');
  });

  test(`offline host isolation ${width}`, async ({page}) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.hostCalls = [];
      const host = {
        widgetState: {modelContent: {tab: 'inventory', rule: 'NS03'}},
        setWidgetState(snapshot) {
          window.hostCalls.push(snapshot);
          throw new Error('Unexpected host write');
        }
      };
      Object.defineProperty(window, 'openai', {get() {
        window.hostCalls.push('read host');
        return host;
      }});
    });
    await openExplorer(page, width);
    const selected = page.getByRole('tab', {selected: true});
    const pick = page.locator('#ns-rule');
    await expect(selected).toHaveId('nav-framework');
    await expect(pick).toHaveValue(catalog.framework.rules[0].id);
    await pick.selectOption('NS02');
    await page.locator('#nav-research').click();
    await checkPanelEntry(page, 'research', page.locator('#research-pick'));
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('openai:set_globals', {detail: {
        get globals() {
          window.hostCalls.push('read event');
          return {widgetState: {modelContent: {tab: 'repos', rule: 'NS04'}}};
        }
      }}));
    });
    await checkTab(page, 'research');
    await page.keyboard.press('Home');
    await checkTab(page, 'framework');
    await expect(pick).toHaveValue('NS02');
    expect(await page.evaluate(() => window.hostCalls)).toEqual([]);
    expect(errors).toEqual([]);
  });
}
