/* L1 feedback_mode_exec — uji unit & kontrak penyatuan kontrol Audio & Haptik (Item #3) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.RDI_TEST_ROOT || path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, ev) {
  if (ok) { pass++; console.log('PASS | ' + name + (ev ? ' | ' + ev : '')); }
  else { fail++; console.log('FAIL | ' + name + (ev ? ' | ' + ev : '')); }
}

const sStart = html.indexOf('var _buzzReduced=false;');
const sEnd = html.indexOf('function showStatus(elId,type,html){');
t('Blok feedback terpadu ditemukan di index.html', sStart > 0 && sEnd > sStart);
const block = html.slice(sStart, sEnd);

function makeCtx(opts = {}) {
  const store = Object.assign({}, opts.initialStore || {});
  const oscCalls = [];
  const vibCalls = [];
  let ctxCreates = 0;
  function FakeAudioContext() {
    ctxCreates++;
    return {
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: () => Promise.resolve(),
      createOscillator: () => {
        const osc = {
          type: '',
          frequency: { value: 0 },
          connect: () => {},
          start: () => oscCalls.push(osc.frequency.value),
          stop: () => {}
        };
        return osc;
      },
      createGain: () => ({
        gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
        connect: () => {}
      })
    };
  }
  const buttons = ['both', 'vibrate', 'silent'].map((m) => {
    const attrs = { 'data-fb-mode': m };
    return {
      classList: { toggle: () => {} },
      getAttribute: (k) => attrs[k],
      setAttribute: (k, v) => { attrs[k] = v; },
      _attrs: attrs
    };
  });
  const statusEl = { textContent: '' };
  const ctx = vm.createContext({
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }
    },
    window: {
      AudioContext: FakeAudioContext,
      matchMedia: () => ({ matches: !!opts.reducedMotion })
    },
    navigator: {
      vibrate: (p) => vibCalls.push(p)
    },
    document: {
      querySelectorAll: () => buttons,
      getElementById: (id) => (id === 'cfg-fb-status' ? statusEl : null)
    },
    console
  });
  ctx.window.navigator = ctx.navigator;
  ctx.window.localStorage = ctx.localStorage;
  vm.runInContext(block, ctx);
  return { ctx, store, oscCalls, vibCalls, buttons, statusEl, getCtxCreates: () => ctxCreates };
}

// 1. Migrasi legacy rdi_beep='1' -> mode 'both'
const mLegacy = makeCtx({ initialStore: { rdi_beep: '1' } });
t('Migrasi legacy rdi_beep=1 otomatis memilih mode both', mLegacy.ctx._feedbackMode === 'both');

// 2. Mode 'both': _beep('ok'), _playScanSuccessSound(), _buzz(35) aktif & reuse 1 AudioContext
const env = makeCtx();
env.ctx.setFeedbackMode('both');
env.ctx._beep('ok');
env.ctx._playScanSuccessSound();
env.ctx._buzz(35);
t('Mode both: _beep + _playScanSuccessSound menghasilkan 3 oscillator & 1 vibrate pada 1 AudioContext',
  env.oscCalls.length === 3 && env.vibCalls.length === 1 && env.getCtxCreates() === 1 && env.store.rdi_beep === '1');

// 3. Mode 'vibrate': suara mati (termasuk _playScanSuccessSound), getar tetap aktif
env.oscCalls.length = 0;
env.vibCalls.length = 0;
env.ctx.setFeedbackMode('vibrate');
env.ctx._beep('ok');
env.ctx._playScanSuccessSound();
env.ctx._buzz(25);
t('Mode vibrate: audio + scan chime mati, getar aktif, rdi_beep=0',
  env.oscCalls.length === 0 && env.vibCalls.length === 1 && env.store.rdi_beep === '0');

// 4. Mode 'silent': audio & getar mati semua
env.oscCalls.length = 0;
env.vibCalls.length = 0;
env.ctx.setFeedbackMode('silent');
env.ctx._beep('err');
env.ctx._playScanSuccessSound();
env.ctx._buzz(55);
env.ctx.testFeedback();
t('Mode silent: audio, getar, dan testFeedback diam penuh',
  env.oscCalls.length === 0 && env.vibCalls.length === 0 && /Hening/i.test(env.statusEl.textContent));

// 5. Legacy setBeepPref(true/false) sinkron untuk L2 r2_ux_feedback
env.oscCalls.length = 0;
env.ctx.setBeepPref(true);
t('setBeepPref(true) menyinkronkan mode=both dan rdi_beep=1',
  env.store.rdi_feedback_mode === 'both' && env.store.rdi_beep === '1');
env.ctx.setBeepPref(false);
t('setBeepPref(false) menyinkronkan mode=vibrate dan rdi_beep=0',
  env.store.rdi_feedback_mode === 'vibrate' && env.store.rdi_beep === '0');

// 6. prefers-reduced-motion tetap menahan getaran meski mode 'both'
const rm = makeCtx({ reducedMotion: true });
rm.ctx.setFeedbackMode('both');
rm.ctx.testFeedback();
t('prefers-reduced-motion: reduce tetap menahan getar saat testFeedback mode both',
  rm.vibCalls.length === 0 && rm.oscCalls.length === 2 && /reduced-motion/i.test(rm.statusEl.textContent));

// 7. Kontrak UI: 3 tombol radio + tombol Tes Umpan Balik + min-height >=44px
t('UI: 3 tombol mode radiogroup, #btn-test-feedback, dan min-height:44px tersedia',
  /id="cfg-fb-both"/.test(html) &&
  /id="cfg-fb-vibrate"/.test(html) &&
  /id="cfg-fb-silent"/.test(html) &&
  /id="btn-test-feedback"/.test(html) &&
  /\.fb-mode-btn\{[^}]*min-height:44px/.test(html) &&
  /\.fb-test-btn\{[^}]*min-height:44px/.test(html));

console.log('---- feedback_mode_exec: ' + pass + ' PASS / ' + fail + ' FAIL ----');
process.exit(fail ? 1 : 0);
