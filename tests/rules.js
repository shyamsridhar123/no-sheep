import { expect } from '@playwright/test';
import catalog from '../anti-slop-catalog.json' with { type: 'json' };

export async function checkFilters(page) {
  const search = page.getByRole('searchbox', {name: 'Find a rule'});
  const filter = page.getByRole('combobox', {name: 'Rule family', exact: true});
  const count = page.locator('#ns-count');
  await expect(search).toBeVisible({timeout: 2000});
  await search.fill('ns02');
  await filter.selectOption('Structure and reuse');
  await expect(count).toHaveText('1 rule');
  await expect(page.getByRole('heading',{name:catalog.framework.rules[1].title,exact:true})).toBeVisible();
  await filter.selectOption('Intent and scope');
  await expect(count).toContainText('No matching rules');
  await search.focus();
  await page.keyboard.press('Tab');
  await expect(filter).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button',{name:'Reset filters'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(search).toBeFocused();
  await expect(count).toHaveText(`${catalog.framework.rules.length} rules`);
  const picker = page.locator('#ns-rule');
  await expect(picker).toHaveValue('NS02');
  await expect(page.getByRole('heading', {name:catalog.framework.rules[1].title, exact:true})).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(picker).toBeFocused();
  await page.keyboard.press('End');
  const last = catalog.framework.rules.at(-1);
  await expect(picker).toHaveValue(last.id);
  await expect(page.getByRole('heading', {name:last.title, exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
}

export async function checkRule(detail, rule) {
  expect(await detail.evaluate(el => document.documentElement.scrollWidth <= window.innerWidth),rule.id).toBe(true);
  await expect(detail.getByText(rule.exception, {exact:false}).last()).toBeVisible();
  await expect(detail.locator('pre code:visible')).toHaveCount(2);
  expect(await detail.locator('pre code').allTextContents()).toEqual([rule.before,rule.after]);
  const refs = new Set(rule.patternIds.flatMap(id => catalog.patterns.find(p=>p.id===id).sourceIds));
  await expect(detail.locator('.sources a:visible')).toHaveCount(refs.size);
  expect(await detail.locator('.sources a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))))
    .toEqual([...refs].map(id=>catalog.sources.find(s=>s.id===id).url));
}
