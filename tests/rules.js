import { expect } from '@playwright/test';
import catalog from '../anti-slop-catalog.json' with { type: 'json' };

export async function checkFocus(control, outlineStyle = 'auto') {
  await expect(control).toBeFocused();
  await expect(control).toBeInViewport();
  await expect(control).toHaveCSS('outline-style', outlineStyle);
  expect(await control.evaluate(el => {
    const style = getComputedStyle(el);
    return el.matches(':focus-visible') && parseFloat(style.outlineWidth) > 0 &&
      style.outlineColor !== 'rgba(0, 0, 0, 0)';
  }), `Visible focus on ${control}`).toBe(true);
}

export async function checkFilters(page, outlineStyle = 'auto') {
  const search = page.getByRole('searchbox', {name: 'Find a rule'});
  const filter = page.getByRole('combobox', {name: 'Rule family', exact: true});
  const count = page.locator('#ns-count');
  const picker = page.locator('#ns-rule');
  const options = picker.locator('option');
  const visibleDetails = page.locator('#ns-detail:visible, article.rule:visible');
  const {rules} = catalog.framework;
  const ns02 = rules.find(rule => rule.id === 'NS02');
  const heading = visibleDetails.getByRole('heading', {name: ns02.title, exact: true});

  async function checkMatch() {
    await expect(count).toHaveText('1 rule');
    await expect(picker).toBeEnabled();
    await expect(options).toHaveCount(1);
    await expect(picker).toHaveValue(ns02.id);
    await expect(visibleDetails).toHaveCount(1);
    await expect(heading).toBeVisible();
  }

  async function changeFamily(key, family) {
    await page.keyboard.press(key);
    await expect(filter).toHaveValue(family);
    await expect(search).toHaveValue('ns02');
    await expect(count).toBeVisible();
    await expect(picker).toBeVisible();
    if (family === ns02.family) {
      await checkMatch();
    } else {
      await expect(count).toHaveText('No matching rules');
      await expect(picker).toBeDisabled();
      await expect(options).toHaveCount(0);
      await expect(visibleDetails).toHaveCount(0);
    }
    await checkFocus(filter, outlineStyle);
  }

  await checkFocus(search, outlineStyle);
  await page.keyboard.type('ns02');
  await checkMatch();
  await page.keyboard.press('Tab');
  await checkFocus(filter, outlineStyle);
  await expect(filter).toHaveValue('');
  await changeFamily('ArrowDown', 'Intent and scope');
  await changeFamily('ArrowDown', ns02.family);
  await changeFamily('ArrowUp', 'Intent and scope');
  await page.keyboard.press('Tab');
  await checkFocus(page.getByRole('button',{name:'Reset filters'}), outlineStyle);
  await page.keyboard.press('Enter');
  await checkFocus(search, outlineStyle);
  await expect(search).toHaveValue('');
  await expect(filter).toHaveValue('');
  await expect(count).toHaveText(`${rules.length} rules`);
  await expect(picker).toBeEnabled();
  await expect(options).toHaveCount(rules.length);
  await expect(picker).toHaveValue(ns02.id);
  await expect(visibleDetails).toHaveCount(1);
  await expect(heading).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await checkFocus(picker, outlineStyle);
  await page.keyboard.press('End');
  const last = rules.at(-1);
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
