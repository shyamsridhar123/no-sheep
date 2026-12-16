import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import catalog from '../anti-slop-catalog.json' with {type:'json'};
import {checkFilters, checkRule} from './rules.js';

for (const width of [320, 1280]) {
  test(`site keyboard family ${width}`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.goto('/explorer/');
    const search = page.getByRole('searchbox', {name: 'Find a rule'});
    await expect(search).toBeVisible();
    await expect.poll(async () => {
      await page.keyboard.press('Tab');
      return search.evaluate(el => el.matches(':focus-visible'));
    }, {intervals: [50], message: 'Tab reaches Find a rule with keyboard focus'}).toBe(true);
    await checkFilters(page);
  });

  test(`site navigation ${width}`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.goto('/explorer/');
    const select=page.locator('#ns-rule');
    await expect(select).toBeVisible();
    for (const rule of catalog.framework.rules) {
      await select.selectOption(rule.id);
      const detail = page.locator('article.rule:visible');
      await expect(detail).toHaveAttribute('data-rule',rule.id);
      await checkRule(detail,rule);
    }
  });

  test.describe('no-JS reference',()=>{
    test.use({javaScriptEnabled:false,viewport:{width,height:800}});
    test(`deep link, exact brief and portable files ${width}`, async ({page})=>{
      await page.goto('/rules/#ns02');
      await expect(page.locator('#ns02')).toBeInViewport();
      for (const rule of catalog.framework.rules) await checkRule(page.locator('#'+rule.id.toLowerCase()),rule);
      await page.goto('/brief/');
      const brief = readFileSync('no-sheep-agent.md','utf8').replaceAll('\r\n','\n');
      await expect(page.locator('#brief')).toBeVisible();
      expect(await page.locator('#brief').inputValue()).toBe(brief);
      for (const file of ['no-sheep-agent.md','anti-slop-explorer.html','anti-slop-catalog.json']) {
        expect(readFileSync(`dist/${file}`).equals(readFileSync(file))).toBe(true);
      }
      await page.goto('/anti-slop-explorer.html');
      const fallback = page.getByRole('link', {name:'anti-slop-field-guide.md'});
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveAttribute('href','anti-slop-field-guide.md');
      const response = await page.request.get('/anti-slop-field-guide.md');
      expect(response.ok()).toBe(true);
      expect((await response.body()).equals(readFileSync('anti-slop-field-guide.md'))).toBe(true);
      const markdown = await response.text();
      for (const [label, issue] of [['PDD is mandatory',14],['paired pilot',7]]) {
        const target = markdown.split(`[${label}](`)[1]?.split(')')[0];
        expect(target, label).toBe(`https://github.com/shyamsridhar123/no-sheep/issues/${issue}`);
      }
      // Check local companions without fetching external references or publishing evaluator notes.
      for (const [, file] of markdown.matchAll(/\]\(([\w.-]+\.(?:md|html|json))(?:#[^)]*)?\)/g)) {
        const companion = await page.request.get(new URL(file, response.url()).href);
        expect(companion.ok(), file).toBe(true);
        expect((await companion.body()).equals(readFileSync(file)),file).toBe(true);
      }
      await page.goto('/explorer/');
      await expect(page.locator('#ns-rule')).toBeHidden();
      await expect(page.locator('article.rule:visible')).toHaveCount(catalog.framework.rules.length);
      for (const rule of catalog.framework.rules) await checkRule(page.locator('#'+rule.id.toLowerCase()),rule);
      await page.goto('/pdd/');
      await expect(page.locator('main')).toContainText('Counterexamples');
      await page.goto('/review/');
      await expect(page.locator('main')).toContainText('saveRecentOrder');
      const guide = readFileSync('anti-slop-field-guide.md','utf8').replaceAll('\r\n','\n');
      const recipes = ['ns04','ns03','ns05','ns06','ns09'].map(id => {
        const section = guide.split(`<a id="${id}">`)[1].split('<a id=')[0];
        const diff = section.split('```diff\n')[1].split('```')[0];
        const rule = catalog.framework.rules.find(rule => rule.id.toLowerCase() === id);
        for (const [key, marker] of [['before','-'],['after','+']]) {
          const lines = diff.trimEnd().split('\n').filter(line => line.startsWith(marker) || line.startsWith(' '));
          expect(lines.map(line => line.slice(1)).join('\n'),id).toBe(rule[key]);
        }
        const caller = section.split('**Caller check** ')[1].split('\n')[0].replaceAll('`','');
        return {caller, exception:rule.exception, diff:diff.trimEnd()};
      });
      const main = page.locator('main');
      for (const [label, key] of [['Caller check','caller'],['Keep it when justified','exception']]) {
        const labels = page.getByText(label, {exact:true}).filter({visible:true});
        await expect(main.locator('p:visible').filter({has:labels})).toHaveText(
          recipes.map(recipe => `${label} ${recipe[key]}`), {useInnerText:true});
      }
      const rendered = await main.locator('pre code:visible').allInnerTexts();
      expect(rendered.slice(-recipes.length).map(text => text.trimEnd())).toEqual(recipes.map(recipe => recipe.diff));
    });
  });
}
