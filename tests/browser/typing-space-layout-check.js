async (page) => {
  const baseURL = new URL(page.url()).origin;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const input = () => page.getByRole('textbox', { name: 'Typing test input', exact: true });
  const text = async () => (await page.locator('#typing-target').textContent()).split('Text to type: ')[1].trim();
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const measure = () => page.evaluate(() => {
    const panel = document.querySelector('[data-focus-typing]');
    const surface = panel.querySelector('.type-surface');
    const hud = panel.querySelector('[role="progressbar"]').parentElement;
    const p = panel.getBoundingClientRect(), s = surface.getBoundingClientRect(), h = hud.getBoundingClientRect();
    const track = panel.querySelector('.type-track');
    const caret = track.lastElementChild.getBoundingClientRect();
    return {
      panel: { x:p.x,y:p.y,width:p.width,height:p.height },
      surface: { x:s.x,y:s.y,width:s.width,height:s.height },
      insets: { left:s.left-p.left,right:p.right-s.right,top:h.top-p.top,bottom:p.bottom-s.bottom },
      hudGap:s.top-h.bottom,font:parseFloat(getComputedStyle(track).fontSize),
      focused:document.activeElement?.getAttribute('aria-label') === 'Typing test input',
      overflow:document.documentElement.scrollWidth > innerWidth,
      caretFits:caret.left >= s.left-2 && caret.right <= s.right+2 && caret.top >= s.top-2 && caret.bottom <= s.bottom+2,
    };
  });
  await page.setViewportSize({ width:1920,height:1080 });
  await page.goto(`${baseURL}/`);
  await input().waitFor({ state:'attached' });
  const intro = page.getByRole('button', { name:'Dismiss the introduction' });
  if (await intro.count()) await intro.click();
  await page.getByRole('radio', { name:'Timed',exact:true }).click();
  await page.getByRole('radio', { name:'120s',exact:true }).click();
  await input().focus();
  for (let i=0;i<20;i++) await page.keyboard.press('Space');
  assert(await page.getByText('Start typing to begin', {exact:false}).count(), 'Leading spaces started the timer');
  assert(await page.locator('.type-track .line-through').count() === 0, 'Leading spaces skipped text');
  const target = await text();
  await page.keyboard.type(target[0]);
  await page.keyboard.press('Space');
  const skipped = target.split(' ')[0].length-1;
  assert(await page.locator('.type-track .line-through').count() === skipped, 'The partially typed word did not skip correctly');
  for (let i=0;i<30;i++) await page.keyboard.press('Space');
  // Include the physical key's repeat path, not just separate key presses.
  await page.keyboard.down('Space'); await page.keyboard.down('Space'); await page.keyboard.up('Space');
  await input().evaluate(el => el.dispatchEvent(new InputEvent('beforeinput', {
    bubbles:true,cancelable:true,inputType:'insertText',data:'   ',
  })));
  assert(await page.locator('.type-track .line-through').count() === skipped, 'Repeated Space skipped an untouched word');
  const next = target.split(' ')[1];
  await page.keyboard.type(next[0]); await page.keyboard.press('Space');
  assert(await page.locator('.type-track .line-through').count() === skipped+next.length-1, 'Typing did not unlock skipping the next word');
  await page.keyboard.press('Tab');
  const fresh = await text();
  await page.keyboard.type(fresh.split(' ')[0]+' ');
  for (let i=0;i<10;i++) await page.keyboard.press('Space');
  assert(await page.locator('.type-track .line-through').count() === 0, 'Extra spaces after a complete word skipped text');
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  const afterTab = await text();
  await page.keyboard.press('Enter');
  assert(afterTab === await text(), 'Tab and Enter restarted twice');
  const layouts = [];
  for (const [width,height] of [[1920,1080],[1440,900],[768,1024],[390,844],[320,640],[844,390]]) {
    await page.setViewportSize({width,height});
    await page.keyboard.press('Tab');
    await page.keyboard.type((await text())[0]);
    await settle();
    const layout = await measure();
    assert(!layout.overflow, `${width}px layout overflows horizontally`);
    assert(layout.focused, `${width}px resize/restart lost focus`);
    assert(layout.caretFits, `${width}px caret is clipped`);
    for (const [side,gap] of Object.entries(layout.insets)) assert(gap >= 19, `${width}px has no ${side} breathing room`);
    assert(layout.hudGap >= 31, `${width}px stats and words are crowded`);
    if (width === 1920) {
      assert(layout.panel.width >= 1250 && layout.surface.width > 1100, 'Desktop typing area was not enlarged');
      assert(layout.font === 28, 'Desktop focus text is not the intended readable size');
    }
    if (height === 390) {
      await page.mouse.move(width/2,height/2); await page.mouse.wheel(0,600);
      assert(await page.locator('[data-focus-typing]').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight+2), 'Short-screen bottom padding cannot be reached');
    }
    layouts.push({width,height,...layout});
  }
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
  await page.keyboard.press('Tab');
  const longText = await text();
  await page.keyboard.type(longText.slice(0,280));
  await settle();
  assert((await measure()).caretFits, 'Caret went off-screen after wrapping through several lines');
  const currentText = await text();
  for (let i=0;i<10;i++) { await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); }
  assert(currentText !== await text(), 'Rapid restarts did not refresh the text');
  assert((await measure()).focused, 'Rapid restarts lost focus');
  await page.keyboard.type((await text()).slice(0,16));
  await settle();
  await page.screenshot({path:'output/playwright/typing-room-dark.png',fullPage:true});
  await page.emulateMedia({colorScheme:'light'});
  await page.screenshot({path:'output/playwright/typing-room-light.png',fullPage:true});
  // Approximate 200% desktop browser zoom through the equivalent CSS viewport.
  await page.setViewportSize({width:720,height:450});
  await page.keyboard.press('Tab'); await page.keyboard.type((await text())[0]); await settle();
  assert(!(await measure()).overflow, 'Zoom-sized viewport overflows');
  await page.setViewportSize({width:390,height:844});
  await page.keyboard.press('Tab'); await page.keyboard.type((await text())[0]); await settle();
  await page.screenshot({path:'output/playwright/typing-room-mobile.png',fullPage:true});
  await page.keyboard.press('Shift+Tab');
  assert(!await input().evaluate(el => el === document.activeElement), 'Shift+Tab cannot leave the input');
  await page.keyboard.press('Escape');
  await page.getByRole('radio',{name:'Code',exact:true}).click();
  await page.locator('.type-surface').click();
  await page.keyboard.type((await text()).slice(0,12));
  await settle();
  assert((await measure()).focused, 'Pointer activation of the typing surface failed');
  assert((await measure()).caretFits, 'Code caret is clipped');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:1440,height:900});
  await page.goto(`${baseURL}/settings`);
  await page.getByRole('radiogroup',{name:'Text size',exact:true}).getByRole('radio',{name:'Large',exact:true}).click();
  await page.goto(`${baseURL}/`);
  await input().focus(); await page.keyboard.type((await text())[0]); await settle();
  assert((await measure()).font === 32 && (await measure()).caretFits, 'Large desktop text or caret is wrong');
  await page.setViewportSize({width:320,height:640}); await settle();
  assert(!(await measure()).overflow && (await measure()).caretFits, 'Large text is clipped on a narrow screen');
  await page.keyboard.press('Escape');
  await page.goto(`${baseURL}/settings`);
  await page.getByRole('radiogroup',{name:'Text size',exact:true}).getByRole('radio',{name:'Regular',exact:true}).click();
  await page.setViewportSize({width:1440,height:900});
  return {passed:['word-start spaces ignored','partial-word skip','repeated and held Space','touch spaces','normal separators','Tab/Enter','six viewport sizes','four-sided padding','multi-line caret','rapid restarts','dark/light themes','reduced motion','zoom-sized layout','Shift+Tab','pointer activation','code mode','large text setting'],layouts};
}
