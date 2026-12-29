import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import catalog from '../anti-slop-catalog.json' with {type:'json'};
import {checkFilters, checkRule} from './rules.js';

const brief = readFileSync('no-sheep-agent.md','utf8').replaceAll('\r\n','\n');
const experimental = 'Experimental — comparative effectiveness unverified.';
const release = 'https://github.com/shyamsridhar123/no-sheep/releases/tag/v0.1.0';
const order = catalog.framework.rules.find(r => r.id === 'NS01');
const proposal = ['showTotal(order.total)', ...order.before.split('\n')];

async function fits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

// Per-event values and totals, first with the proposed line, then without it.
async function historyWrites(scope, id) {
  const table = scope.getByRole('table',{name:'History writes'});
  const [events, counts] = {
    question: [['Render 1','Render 2'], ['Unknown','Unknown','?']],
    remove: [['Render 1','Render 2'], ['1','1','2', '0','0','0']],
    keep: [['Open','Render 1','Render 2'], ['1','0','0','1', '0','0','0','0']],
    ask: [['On open?','On render?'], ['Unknown','Unknown','?']],
  }[id];
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader')).toHaveText([...events, 'Total']);
  await expect(table.locator('tbody .sr-only, .total')).toHaveText(counts);
  await expect(table.getByText('+1',{exact:true})).toHaveCount({question:0, remove:2, keep:1, ask:0}[id]);
}

// Capture only this page's requested write, never the developer's system clipboard.
function captureCopy(page) {
  return page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {value:{
    writeText(text) { window.copied = text; },
  }}));
}

for (const width of [320, 1280]) {
  test(`order decisions ${width}`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.goto('./');
    await page.getByRole('link',{name:'See a sample diff'}).press('Enter');
    await expect(page.getByRole('heading',{name:'Would you keep line 21?'})).toBeInViewport();
    await expect(page.getByText(experimental, {exact:true})).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('link',{name:'Present to your team'}).focus();
    await page.keyboard.press('Tab');
    const example = page.locator('[data-case]:visible');
    // Switching requests should change the verdict without moving the line under review.
    const lineTop = () => example.locator('code').last().evaluate(el => el.getBoundingClientRect().top + scrollY);
    const originalTop = await lineTop();
    for (const [label, caller, heading, reason, check] of [
      ['Display only','On render','Remove',order.reasoning,'Render twice. Expect two formatted totals and 0 history writes'],
      ['Track opens','On open','Keep',order.exception,'Open once, then render twice. Expect 1 history write'],
      ['Unclear','Unknown caller','Ask','Is this handler responsible','before proposing a deletion'],
    ]) {
      const choice = page.getByRole('radio',{name:label});
      await expect(choice).toBeFocused();
      await expect(choice).toBeChecked();
      await expect(example.locator('figcaption')).toContainText(caller);
      expect(await example.locator('code').allTextContents()).toEqual(proposal);
      expect(await lineTop()).toBeCloseTo(originalTop, 0);
      await expect(example.getByRole('heading')).toContainText(heading);
      await expect(example.getByText(reason)).toBeVisible();
      await expect(example.getByText(check)).toBeVisible();
      await historyWrites(example, heading.toLowerCase());
      await fits(page);
      await page.keyboard.press('ArrowRight');
    }
    await expect(page.getByRole('radio',{name:'Display only'})).toBeChecked();
    await example.getByRole('link',{name:'Full example'}).click();
    await expect(page).toHaveURL('./review/#review');
    await expect(page.getByRole('heading',{name:'One-pass review'})).toBeInViewport();
    await expect(page.locator('main')).toContainText('Open once and rerender twice: one update');
  });

  test(`site keyboard family ${width}`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.goto('./explorer/');
    const search = page.getByRole('searchbox', {name: 'Find a rule'});
    await expect(search).toBeVisible();
    // Bound keyboard travel by keystrokes, not how fast the host can send them.
    for (let tabs = 0; tabs < 48; tabs++) {
      await page.keyboard.press('Tab');
      if (await search.evaluate(el => el.matches(':focus'))) break;
    }
    await checkFilters(page, 'solid');
  });

  test(`site navigation ${width}`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.goto('./explorer/');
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
    test(`first review and editor setup ${width}`, async ({page}) => {
      await page.goto('./');
      const main = page.locator('main');
      await main.getByRole('link',{name:/A staged change/}).click();
      await expect(page).toHaveURL('./start/');
      await expect(main.getByRole('link',{name:'Download No-Sheep v0.1.0'})).toHaveAttribute('href',release);
      for (const command of ['py -3 -I scripts/install.py','python3 -I scripts/install.py']) {
        await expect(main).toContainText(command);
      }
      await main.getByRole('link',{name:'Review a staged change',exact:true}).click();
      await expect(page.locator(':target')).toBeInViewport();
      const command = 'no-sheep review --staged --intent "Format totals without changing history"';
      await expect(main.locator('pre').filter({hasText:command})).toHaveText(
        'no-sheep --version\ngit diff --cached\n' + command);
      await expect(main).toContainText('pending_review');
      await expect(main).toContainText('Try the demo with 0.2.0-dev');
      await expect(main.locator('tbody tr')).toHaveCount(3);
      await fits(page);
      await main.getByRole('link',{name:'Open it in VS Code'}).click();
      await expect(page).toHaveURL('./editor/');
      for (const step of [command, 'scripts/package_editor.py', 'No-Sheep: Review Change Locally',
        'No-Sheep: Clear Review', '--uninstall-extension']) {
        await expect(main).toContainText(step);
      }
      await fits(page);
      await main.getByRole('link',{name:'Review without the extension'}).click();
      await expect(main).toContainText('--preview-reviewer codex');
      await expect(main).toContainText('Stop here to keep it local.');
      await page.goto('./pdd/');
      await expect(main).toContainText('--verification FILE');
      await main.getByRole('link',{name:'VS Code proof view'}).click();
      await expect(page.locator(':target')).toHaveText('Inspect a proof plan');
      await expect(main).toContainText('Check a staged proof plan');
    });

    test(`deep link, exact brief and portable files ${width}`, async ({page}, testInfo)=>{
      await page.goto('./rules/#ns02');
      await expect(page.locator('#ns02')).toBeInViewport();
      for (const rule of catalog.framework.rules) await checkRule(page.locator('#'+rule.id.toLowerCase()),rule);
      await page.goto('./brief/#optional-client-setup');
      await expect(page.getByRole('link',{name:'Download No-Sheep v0.1.0'})).toHaveAttribute('href',release);
      await expect(page.locator('#optional-client-setup')).toBeInViewport();
      await expect(page.locator('#brief')).toBeVisible();
      expect(await page.locator('#brief').inputValue()).toBe(brief);
      await expect(page.getByText(experimental, {exact:true})).toBeVisible();
      await expect(page.locator('main')).toContainText('no-sheep review --staged');
      await expect(page.locator('main')).toContainText('pending_review');
      await expect(page.locator('main')).toContainText('--result "../reply.json"');
      await expect(page.locator('main')).toContainText('no-sheep uninstall codex');
      await expect(page.locator('main')).toContainText('Claude Code');
      for (const file of ['no-sheep-agent.md','anti-slop-explorer.html','anti-slop-catalog.json','LICENSE']) {
        const response = await page.request.get(file);
        expect((await response.body()).equals(readFileSync(file)),file).toBe(true);
      }
      await page.goto('./anti-slop-explorer.html');
      const fallback = page.getByRole('link', {name:'anti-slop-field-guide.md'});
      await expect(fallback).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(fallback).toBeFocused();
      await expect(page.locator('button:visible, select:visible, input:visible')).toHaveCount(0);
      await expect(fallback).toHaveAttribute('href','anti-slop-field-guide.md');
      const response = await page.request.get('./anti-slop-field-guide.md');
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
      await page.goto('./explorer/');
      await expect(page.locator('#ns-rule')).toBeHidden();
      await expect(page.locator('article.rule:visible')).toHaveCount(catalog.framework.rules.length);
      for (const note of catalog.deepDives) {
        for (const file of [note.report, note.inventory].filter(Boolean)) {
          await expect(page.locator(`a[download][href="../${file}"]`)).toBeVisible();
        }
      }
      for (const name of ['anti-slop-explorer.html','anti-slop-field-guide.md']) {
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.locator(`a[download][href="../${name}"]`).click(),
        ]);
        expect(download.suggestedFilename()).toBe(name);
        await download.saveAs(testInfo.outputPath(name));
        expect(readFileSync(testInfo.outputPath(name)).equals(readFileSync(name))).toBe(true);
      }
      for (const rule of catalog.framework.rules) await checkRule(page.locator('#'+rule.id.toLowerCase()),rule);
      await page.goto('./pdd/');
      await expect(page.locator('main')).toContainText('Counterexamples');
      await page.goto('./review/');
      await expect(page.locator('main')).toContainText('saveRecentOrder');
      const guide = readFileSync('anti-slop-field-guide.md','utf8').replaceAll('\r\n','\n');
      const note = guide.split('<a id="project-note">')[1].split('```text\n')[1].split('```')[0];
      await expect(page.locator('main pre code.language-text').filter({hasText:'NS04 |'})).toHaveText(note);
      await expect(page.locator('main')).toContainText('Neither is protected');
      for (const [id, lang] of [['labels-js','js'], ['labels-py','python']]) {
        await page.locator(`main a[href="#${id}"]`).click();
        await expect(page.locator(`#${id}`)).toBeInViewport();
        const example = guide.split(`<a id="${id}">`)[1].split('```' + lang + '\n')[1].split('```')[0];
        await expect(page.locator(`main pre code.language-${lang}`).filter({hasText: '<AB>'})).toHaveText(example);
      }
      await fits(page);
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
      await page.context().setOffline(true);
      await page.goto(pathToFileURL(testInfo.outputPath('anti-slop-explorer.html')).href);
      await page.keyboard.press('Tab');
      await expect(fallback).toBeFocused();
      expect(await fallback.evaluate(el => el.href)).toBe(pathToFileURL(testInfo.outputPath('anti-slop-field-guide.md')).href);
    });
  });
}

async function trailFromFence(page) {
  const path = page.locator('#review-path');
  await expect.poll(() => path.evaluate(el => el.style.strokeDashoffset)).toBe('0');
  // Compare the ends of the stroke itself, not the bounding box of its joins.
  const [start,end] = await path.evaluate(el => [0,el.getTotalLength()].map(distance => {
    const {x,y} = el.getPointAtLength(distance).matrixTransform(el.getScreenCTM());
    return {x,y};
  }));
  const gate = await page.locator('.fence').boundingBox();
  expect(start.x).toBeCloseTo(gate.x,0);
  expect(start.y).toBeCloseTo(gate.y,0);
  return end;
}

test('scroll from the fence to the proposed write', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('./');
  const trail = page.locator('.trail');
  const offset = () => trail.locator('#review-path').evaluate(path => Number(path.style.strokeDashoffset));
  for (const width of [1280, 390]) {
    await page.setViewportSize({width,height:800});
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(offset).toBe(1);
    await page.evaluate(() => window.scrollTo({top:230,behavior:'instant'}));
    await expect.poll(offset).toBeLessThan(1);
    expect(await offset()).toBeGreaterThan(0);
    await expect(trail.locator('g')).toBeInViewport();
    const marker = await trail.locator('g').boundingBox();
    expect(marker.width).toBeGreaterThan(10);
    await fits(page);
    const line = page.locator('[data-case="remove"] .line').last();
    await line.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
    const end = await trailFromFence(page);
    const target = await line.boundingBox();
    expect(end.x).toBeCloseTo(target.x,0);
    expect(end.y).toBeCloseTo(target.y + target.height / 2,0);
    await page.evaluate(() => window.scrollTo({top:0,behavior:'instant'}));
    await expect.poll(offset).toBe(1);
  }
  await page.getByRole('checkbox',{name:'Pause animation'}).check();
  await expect(trail).toBeHidden();
  await expect(page.getByRole('button',{name:'Replay history trace'})).toHaveCount(0);
  await historyWrites(page,'remove');
});

test('sheep follow reading progress across the docs', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  const pause = page.getByRole('checkbox',{name:'Pause animation'});
  const scene = page.locator('.scenery');
  const rail = page.locator('.rail');
  const trail = page.locator('.trail');
  const marker = trail.locator('g');
  const seek = fraction => page.evaluate(t => window.scrollTo({
    top:t * (document.documentElement.scrollHeight - innerHeight), behavior:'instant',
  }), fraction);
  const fill = rail.locator('span');
  const progress = () => fill.evaluate(el => {
    const track = el.parentElement.getBoundingClientRect();
    return (el.getBoundingClientRect().right - track.left) / track.width;
  });
  const pose = () => fill.evaluate(el => getComputedStyle(el,'::after').backgroundPositionX);
  for (const path of ['start','editor','brief','implement','review','pilot','pdd','guide','explorer','rules']) {
    await page.goto(`./${path}/`);
    await expect(page.getByText(experimental, {exact:true})).toBeVisible();
    if (path === 'explorer') await expect(page.locator('#ns-rule')).toBeVisible();
    await expect(scene.locator('.sheep')).toBeInViewport();
    await expect(rail).toBeHidden();
    await expect(pause).toBeInViewport();
    await page.evaluate(() => document.fonts.ready);
    await seek(1);
    await expect(rail).toBeVisible();
    await expect(rail).toBeInViewport();
    await expect.poll(progress).toBeCloseTo(1,2);
  }
  for (const width of [1280,320]) {
    await page.setViewportSize({width,height:800});
    await page.evaluate(() => window.scrollTo({top:75,behavior:'instant'}));
    await expect(marker).toBeInViewport();
    await expect(marker).toHaveCSS('opacity','1');
    const opening = page.locator('.sl-markdown-content > :first-child');
    await opening.evaluate(el => el.scrollIntoView({block:'start',behavior:'instant'}));
    const end = await trailFromFence(page);
    const text = await opening.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const {x,y,height} = range.getClientRects()[0];
      return {x,center:y + height / 2};
    });
    const plus = await marker.boundingBox();
    expect(plus.x + plus.width).toBeLessThan(text.x);
    expect(plus.x + plus.width / 2).toBeCloseTo(end.x,0);
    expect(plus.y + plus.height / 2).toBeCloseTo(end.y,0);
    expect(Math.abs(end.y - text.center)).toBeLessThan(2);
    await expect(marker).toHaveCSS('opacity','1');
    await seek(.75);
    await expect.poll(progress).toBeCloseTo(.75,2);
    const landing = await pose();
    await seek(.5);
    await expect.poll(progress).toBeCloseTo(.5,2);
    expect(await pose()).not.toBe(landing);
    await fits(page);
    await seek(0);
    await expect(pause).toBeInViewport();
    await expect(marker).toHaveCSS('opacity','0');
  }
  await pause.press('Space');
  await expect(trail).toBeHidden();
  await expect.poll(() => scene.evaluate(el => el.getAnimations({subtree:true}).map(a => a.playState))).toContain('paused');
  await seek(.5);
  await expect(rail).toBeHidden();
  await seek(0);
  await pause.press('Space');
  await seek(.5);
  await expect(rail).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});
  await seek(0);
  await expect(pause).toBeHidden();
  await expect(scene.locator('.sheep')).toBeInViewport();
  await seek(.5);
  await expect(rail).toBeHidden();
  await expect(trail).toBeHidden();
  expect(await page.locator('main').evaluate(el => el.getAnimations({subtree:true}).length)).toBe(0);
});

test('section links clear the reading bar once', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  for (const width of [1280,320]) {
    await page.setViewportSize({width,height:800});
    for (const path of ['pdd/#how-much-proof-is-enough','guide/#pattern-catalog','rules/#ns02']) {
      await page.goto(`./${path}`);
      const rail = page.locator('.rail');
      await expect(rail).toBeVisible();
      const track = await rail.boundingBox();
      const target = await page.locator(':target').boundingBox();
      const gap = target.y - (track.y + track.height);
      expect(gap, path).toBeGreaterThan(0);
      expect(gap, path).toBeLessThan(32);
    }
  }
});

test('history replay and reduced motion', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('./#example');
  const chart = page.getByRole('table',{name:'History writes'});
  const replay = page.getByRole('button',{name:'Replay history trace'});
  const states = () => chart.evaluate(t => t.getAnimations({subtree:true}).map(a => a.playState));
  await chart.scrollIntoViewIfNeeded();
  await expect.poll(states).toContain('finished');
  await chart.evaluate(t => t.getAnimations({subtree:true}).forEach(a => a.finish()));
  await replay.press('Enter');
  await expect.poll(states).toContain('running');
  await page.getByRole('radio',{name:'Track opens'}).check();
  await expect.poll(states).toContain('running');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(states).toEqual([]);
  await expect(page.locator('.trail')).toBeHidden();
  await expect(replay).toHaveCount(0);
  await page.getByRole('radio',{name:'Unclear'}).check();
  await historyWrites(page,'ask');
  await page.goto('./present/#keep');
  await historyWrites(page,'keep');
  await expect(replay).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await historyWrites(page,'ask');
  expect(await page.locator('.tour').evaluate(el => el.getAnimations({subtree:true}).length)).toBe(0);
});

test.describe('static reference',()=>{
  test.use({javaScriptEnabled:false,viewport:{width:320,height:800}});
  test('sheep motion is optional', async ({page}) => {
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto('./');
    const pause = page.getByRole('checkbox',{name:'Pause animation'});
    const scenery = page.locator('.scenery');
    const states = () => scenery.evaluate(el => [...new Set(el.getAnimations({subtree:true}).map(a => a.playState))]);
    await expect.poll(states).toEqual(['running']);
    await pause.press('Space');
    await expect.poll(states).toEqual(['paused']);
    // Seek the paused animation instead of depending on the browser's frame rate.
    const [start, mid, end] = await scenery.evaluate(el => {
      const sheep = el.querySelector('.sheep');
      const animations = el.getAnimations({subtree:true});
      const {duration,delay} = el.querySelector('.crossing').getAnimations()[0].effect.getTiming();
      return [2,2.5,3].map(hops => {
        for (const a of animations) a.currentTime = hops * duration + delay;
        const {x,y} = sheep.getBoundingClientRect();
        return {x,y,frameOffset:sheep.querySelector('img').getBoundingClientRect().x - x};
      });
    });
    expect(mid.y).toBeLessThan(Math.min(start.y,end.y));
    expect(mid.x).toBeCloseTo((start.x + end.x) / 2, 0);
    expect(start.x).not.toEqual(end.x);
    // Frame zero is the airborne pose, also shown when motion is disabled.
    expect(start.frameOffset).not.toBeCloseTo(0,0);
    expect(mid.frameOffset).toBeCloseTo(0,0);
    await pause.press('Space');
    await expect.poll(states).toEqual(['running']);
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect.poll(states).toEqual([]);
    await expect(pause).toBeHidden();
    await expect(scenery.locator('.sheep')).toBeInViewport();
  });

  test('playbooks and shared steps without JavaScript', async ({page,baseURL}) => {
    const root = new URL(baseURL).pathname;
    await page.goto('./');
    await expect(page.getByText(experimental, {exact:true})).toBeVisible();
    await expect(page.getByRole('link',{name:'Download No-Sheep v0.1.0'})).toHaveAttribute('href',release);
    await page.getByRole('radio',{name:'Unclear'}).check();
    await expect(page.getByRole('heading',{name:'Ask who owns history'})).toBeVisible();
    await page.getByRole('radio',{name:'Track opens'}).check();
    await expect(page.getByRole('heading',{name:'Keep the write in onOpen'})).toBeVisible();
    await historyWrites(page,'keep');
    await expect(page.getByRole('button',{name:'Replay history trace'})).toHaveCount(0);
    for (const [label,path] of [['A new request','./implement/'],['A code diff','./review/'],['A team trial','./pilot/']]) {
      await page.getByRole('link',{name:'Try it on a change'}).click();
      await expect(page.getByRole('heading',{name:'What are you working on?'})).toBeInViewport();
      await page.getByRole('link',{name:new RegExp(label)}).click();
      await expect(page).toHaveURL(path);
      await page.reload();
      const content = page.locator('main');
      await expect(content).toContainText('When to stop');
      if (path === './pilot/') {
        await expect(content).toContainText('protocol, not a verdict');
        await expect(content).toContainText('post-release research, not a prerequisite for experimental v0.1.0');
        await expect(content).toContainText('rehearsal tasks, not new pilot evidence');
        await expect(content).toContainText('20-minute limit per arm');
        await expect(content).not.toContainText('Second round · protocol before launch');
        await expect(content).not.toContainText('Evaluator key · keep out of sessions');
      } else {
        if (path === './implement/') {
          expect(await content.locator('code').allTextContents()).toContain('"  Ada  Li "');
          await expect(content).toContainText('unchanged stored input');
        } else {
          await expect(content).toContainText('Zero findings.');
          await expect(content).toContainText('Do not edit.');
        }
        await content.getByText('Read the full brief').click();
        await expect(page.locator('#brief')).toBeVisible();
        expect(await page.locator('#brief').inputValue()).toBe(brief);
        await expect(content.getByRole('link',{name:'Open Markdown'})).toHaveAttribute('href',root + 'no-sheep-agent.md');
      }
      await fits(page);
      await page.goto('./');
    }
    const skip = page.getByRole('link',{name:'Skip to content'});
    for (const id of ['question','remove','ask','practice','keep']) {
      await page.goto(`./present/#${id}`);
      await skip.press('Enter');
      await expect(page).toHaveURL(`./present/#${id}`);
      await expect(page.locator('.slide:visible')).toHaveAttribute('id',id);
      await expect(page.locator('.slide:visible')).toBeFocused();
      await expect(page.locator('.slide:visible').getByText(experimental, {exact:true})).toBeVisible();
    }
    const step = page.locator('.slide:visible');
    await expect(step).toContainText(order.exception);
    await historyWrites(step,'keep');
    await expect(step).toContainText('1 history write');
    await expect(step.getByRole('link',{name:'Full example'})).toHaveAttribute('href',root + 'review/#review');
    await expect(step.getByRole('link',{name:'Review playbook'})).toHaveAttribute('href',root + 'review/');
    await step.getByRole('link',{name:'Next'}).press('Enter');
    await expect(step).toHaveAttribute('id','ask');
    await step.getByRole('link',{name:'Previous step'}).press('Enter');
    await expect(step).toHaveAttribute('id','keep');
    await fits(page);
    await step.getByRole('link',{name:/NS01/}).click();
    await expect(page.locator('#ns01')).toBeInViewport();
  });
});

test('brief handoff in both modes', async ({page}) => {
  await captureCopy(page);
  for (const [path, mode] of [['./implement/', 'Implement'], ['./review/', 'Review only']]) {
    await page.goto(path);
    const prompt = brief.split(`**${mode}**`)[1].split('```text\n')[1].split('\n```')[0];
    expect(await page.locator('main pre code').first().textContent()).toBe(prompt);
    await page.getByRole('button',{name:'Copy agent brief'}).click();
    expect(await page.evaluate(() => window.copied)).toBe(brief);
  }
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('denied')); });
  await page.getByRole('button',{name:'Copy agent brief'}).click();
  await expect(page.getByText(/Copy blocked/)).toBeVisible();
  await expect(page.locator('#brief')).toBeFocused();
  expect(await page.locator('#brief').evaluate(t => t.value.slice(t.selectionStart,t.selectionEnd))).toBe(brief);
});

test('present an order review', async ({page,baseURL}) => {
  const root = new URL(baseURL).pathname;
  await captureCopy(page);
  await page.setViewportSize({width:1280,height:720});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('./');
  await page.getByRole('link',{name:'Present',exact:true}).click();
  const slide = page.locator('.slide:visible');
  await expect(slide).toContainText('delete line 21');
  await expect(slide.locator('.annotation')).toHaveCount(0);
  await expect(slide.locator('.output strong')).toHaveText(['3.5','$3.50']);
  await historyWrites(slide,'question');
  await page.evaluate(() => document.fonts.ready);
  const line = slide.locator('.line').last();
  const top = (await line.boundingBox()).y;
  // Inspect each hop from its first frame, even on a slow test host.
  await page.addStyleTag({content:'.rail span { animation-play-state:paused !important }'});
  const hop = () => slide.locator('.rail span').evaluate(el => {
    const from = el.getBoundingClientRect().right;
    el.getAnimations()[0].finish();
    return el.getBoundingClientRect().right - from;
  });
  for (const step of ['remove','keep','ask']) {
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(`./present/#${step}`);
    await expect(slide).toBeFocused();
    await expect(slide.locator('[data-case]')).toHaveAttribute('data-case',step);
    expect((await line.boundingBox()).y).toBeCloseTo(top,0);
    expect(await hop()).toBeGreaterThan(0);
    await historyWrites(slide,step);
    await expect(slide.getByRole('link',{name:'Full example'})).toBeInViewport({ratio:1});
    expect(await slide.evaluate(el => el.querySelector('.stage').getBoundingClientRect().bottom <=
      el.querySelector('nav').getBoundingClientRect().top + 1)).toBe(true);
    expect(await slide.locator('code').allTextContents()).toEqual(proposal);
    await slide.getByRole('button',{name:'Copy step link'}).click();
    expect(await page.evaluate(() => window.copied)).toBe(page.url());
    await fits(page);
  }
  await page.keyboard.press('ArrowLeft');
  await expect(slide).toContainText(order.exception);
  await expect(slide).toBeFocused();
  expect(await hop()).toBeLessThan(0);
  await expect(page.getByRole('link',{name:'Skip to content'})).toHaveAttribute('href','#keep');
  await page.keyboard.press('End');
  await expect(slide.getByRole('link',{name:'Review your diff'})).toHaveAttribute('href',root + 'review/');
  await expect(slide.getByRole('link',{name:'Plan a pilot'})).toHaveAttribute('href',root + 'pilot/');
  await page.keyboard.press('Home');
  await expect(slide).toHaveAttribute('id','question');
  await slide.getByRole('link',{name:'Step 3',exact:true}).click();
  await expect(slide).toHaveAttribute('id','keep');
  await expect(slide.getByRole('link',{name:'Step 3',exact:true})).toHaveAttribute('aria-current','step');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('./');
});

test('homepage references and preview', async ({page,baseURL}) => {
  const root = new URL(baseURL).pathname;
  await page.goto('./');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /order total.*history/i);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content',
    /^Experimental — comparative effectiveness unverified\. .*worked example.*candidate rule NS01.*on render.*once per open/i);
  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', /display-only.*history write/i);
  const hero = page.getByRole('region',{name:'Catch the code you didn’t ask for.'});
  await expect(hero.getByRole('heading',{level:1})).toBeInViewport();
  await expect(hero).toContainText('No-Sheep is a local Git tool and a review brief');
  await expect(hero.getByRole('link',{name:'Get the brief'})).toHaveAttribute('href','./brief/');
  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  const published = process.env.NO_SHEEP_PAGES_URL?.replace(/\/$/, '') ?? '';
  expect(image).toBe(published + '/order-preview.png');
  if (published) await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href',published + '/');
  // The fence is centered in the valley and the jump uses ten 96px poses.
  for (const [file, width, height] of [
    ['order-preview.png', 1200, 630], ['sheep-jump.png', 960, 42],
    ['pasture-day.png', 896, 180], ['pasture-night.png', 896, 180],
  ]) {
    const response = await page.request.get(file);
    expect(response.headers()['content-type'], file).toContain('image/png');
    const png = await response.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], file).toEqual([width, height]);
  }
  for (const width of [1280,961,320]) {
    await page.setViewportSize({width,height:800});
    if (width === 320) await page.getByRole('button',{name:'Menu'}).click();
    const header = page.getByRole('banner');
    await expect(header.getByRole('button',{name:'Search'})).toBeVisible();
    for (const path of ['start/', 'brief/', 'pdd/', 'rules/', 'explorer/']) {
      await expect(header.locator(`a[href="${root}${path}"]:visible`)).toHaveCount(1);
    }
    await fits(page);
  }
  await page.getByRole('banner').getByRole('link',{name:'Playbooks'}).click();
  await expect(page.locator('#pages')).toBeHidden();
  await expect(page.locator('#task-heading')).toBeInViewport();
});

test('project assets, search and offline download', async ({page,baseURL}, testInfo) => {
  const root = new URL(baseURL).pathname;
  if (root !== '/') expect((await page.request.get('/brief/')).status()).toBe(404);
  const loaded = new Set();
  page.on('response', response => {
    if (response.ok()) loaded.add(response.url());
  });
  await page.emulateMedia({colorScheme:'light'});
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({colorScheme:'dark'});
  await expect.poll(() => loaded.has(baseURL + 'pasture-night.png')).toBe(true);
  for (const file of ['sheep.svg','sheep-jump.png','pasture-day.png','fonts/geist-latin.woff2']) {
    expect(loaded).toContain(baseURL + file);
  }
  await page.getByRole('button',{name:'Search'}).click();
  const dialog = page.getByRole('dialog',{name:'Search'});
  await dialog.getByPlaceholder('Search').fill('Rule explorer');
  await dialog.locator(`a[href="${root}explorer/"]`).click();
  await expect(page).toHaveURL('./explorer/');
  const download = page.waitForEvent('download');
  await page.getByRole('link',{name:'download the offline explorer'}).click();
  const file = testInfo.outputPath('anti-slop-explorer.html');
  await (await download).saveAs(file);
  expect(readFileSync(file).equals(readFileSync('anti-slop-explorer.html'))).toBe(true);
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(file).href);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await checkFilters(page, 'solid');
  await page.locator('#nav-research').click();
  for (const note of catalog.deepDives) {
    await page.locator('#research-pick').selectOption(note.id);
    const detail = page.locator('#research-detail');
    await expect(detail).toContainText('Optional files');
    await expect(detail.getByRole('link',{name:'Full review'})).toHaveAttribute('href', note.report);
  }
});
