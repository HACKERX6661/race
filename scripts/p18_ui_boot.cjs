// UI boot decoupled from the 3D engine: Shop, Quests, Account and Settings are pure 2D pages, so they
// now initialise even when the WebGL2 engine cannot start (and the renderer-error panel can be
// dismissed to reach them). This also makes the real built bundle testable in browsers without WebGL2.
const fs = require('fs');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };

// ---------- main.js ----------
let s = fs.readFileSync('src/main.js', 'utf8');
const startMark = '  // UI bootstrap\n';
const endMark = "  window.addEventListener('keydown', unlock, { once: true });\n}\n";
const a = s.indexOf(startMark);
must(a > 0 && s.split(startMark).length === 2, 'UI bootstrap start anchor');
const b = s.indexOf(endMark, a);
must(b > a, 'UI bootstrap end anchor');
let block = s.slice(a, b + endMark.length - 2); // without the closing "}" of boot()

// inside the block: guard the auto-race launch (engine may be null) + add the error-panel dismiss hook
const raceLine = "  if (parseRoute() === 'race' && engine.mode !== 'race') launchRace();";
must(block.includes(raceLine), 'race auto-launch line');
block = block.replace(raceLine, "  if (engine && parseRoute() === 'race' && engine.mode !== 'race') launchRace();");
const bootedLine = '  booted = true;\n  initRouter(handleRoute);';
must(block.includes(bootedLine), 'booted line');
block = block.replace(bootedLine,
`  // Renderer-error panel can be dismissed to reach the 2D pages (Shop, Quests, Account, Settings)
  const errDismiss = $('error-dismiss');
  if (errDismiss) errDismiss.addEventListener('click', () => {
    const ov = $('error-overlay');
    if (ov) ov.classList.add('hidden');
    if (parseRoute() !== 'shop') navigate('shop');
  });

  booted = true;
  initRouter(handleRoute);`);

// 1) replace the block inside boot() with a call
s = s.slice(0, a) + '  initUi();\n' + s.slice(b + endMark.length);

// 2) define initUi() right before boot()
const fnDef = `// 2D interface bootstrap: top nav, menus, garage panels, shop, quests, account, settings, input
// bindings and the router. Needs no WebGL, so it also runs when the 3D engine fails to start.
function initUi() {
${block}}

`;
const bootAnchor = 'async function boot() {';
must(s.split(bootAnchor).length === 2, 'boot anchor');
const bootLineStart = s.lastIndexOf('\n', s.indexOf(bootAnchor) - 2); // start of the banner line before boot
s = s.slice(0, s.indexOf(bootAnchor)) + fnDef + s.slice(s.indexOf(bootAnchor));

// 3) engine-failure path: still boot the UI
const catchOld = `  } catch (err) {
    showError(err && err.message ? err.message : String(err));
    renderProfileStrip();
    return;
  }`;
must(s.split(catchOld).length === 2, 'engine catch block');
s = s.replace(catchOld, `  } catch (err) {
    showError(err && err.message ? err.message : String(err));
    renderProfileStrip();
    // Shop, Quests, Account and Settings are pure 2D — keep them usable even without the 3D engine
    try { initUi(); } catch (e2) { console.error('[ui] init failed', e2); }
    return;
  }`);
fs.writeFileSync('src/main.js', s);
console.log('patched src/main.js');

// ---------- index.html: dismiss button on the renderer-error panel ----------
let h = fs.readFileSync('index.html', 'utf8');
const hOld = `          <p id="error-message" class="error-copy"></p>
        </div>`;
must(h.split(hOld).length === 2, 'error overlay markup');
h = h.replace(hOld, `          <p id="error-message" class="error-copy"></p>
          <button id="error-dismiss" class="btn-primary error-dismiss" type="button">Continue to Shop, Quests &amp; Settings</button>
        </div>`);
fs.writeFileSync('index.html', h);
console.log('patched index.html');

// ---------- style.css ----------
let c = fs.readFileSync('src/style.css', 'utf8');
must(!c.includes('.error-dismiss'), 'error-dismiss css already present');
c += `\n.error-dismiss { margin-top: 14px; }\n`;
fs.writeFileSync('src/style.css', c);
console.log('patched src/style.css');
console.log('p18 done');
