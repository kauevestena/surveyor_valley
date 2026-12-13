// The status bar and the service checklist.
//
// Deliberately sparse: property, clock, instrument state, progress. Anything
// that needs a table belongs in a panel, not permanently over the map.

import { el, clear } from './dom.js';
import { t, num } from './i18n.js';
import { fmtDuration } from '../survey/units.js';
import { specOf, getInstrument } from '../survey/instrument.js';

/**
 * The working day, as a clock face rather than a stopwatch.
 *
 * `elapsedMs` is the honest service time and it is what the debrief reports;
 * this only maps it onto a wall clock that starts when a crew would actually
 * reach the site. Seeing "09:40" turns elapsed time into something the player
 * feels — and it is the same number driving the colour of the light outside.
 */
const DAY_START_MIN = 8 * 60;
export function clockFor(elapsedMs) {
  // One real minute of play is roughly ten minutes of the working day.
  const minutes = DAY_START_MIN + Math.floor(elapsedMs / 6000) * 10;
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function makeHud(root, { onShop, onJobs, onBatch, onToggleSetting, onChecklistToggle, audio } = {}) {
  const field = (labelKey, id, cls = '') =>
    el(`div.hud-field${cls}`, {}, el('span.hud-label', { 'data-i18n': labelKey }), el('span.hud-value', { id }));

  const bar = el(
    'div.hud-bar',
    {},
    // The read-only fields scroll sideways on a phone; the buttons stay put.
    // `display: contents` on a desktop, so the bar lays out exactly as before.
    el(
      'div.hud-scroll',
      {},
      // The wordmark carries the name, so the name is its `alt` rather than a
      // second copy of it beside the picture: a screen reader announcing
      // "Surveyor Valley Surveyor Valley" is what a decorative logo plus a label
      // gets you. `data-i18n-alt` keeps it translated on a language switch.
      el(
        'div.hud-brand',
        {},
        el('img.hud-logo', {
          src: './assets/logo-pixel.png',
          alt: t('app.title'),
          'data-i18n-alt': 'app.title',
          width: '89',
          height: '9',
        }),
      ),
      // The one field allowed to shrink: "Chácara Vista Alegre — Jovelina
      // Sebastiana" is a quarter of a laptop's width on its own. It ends in an
      // ellipsis instead, with the whole name on hover.
      field('hud.property', 'hud-property', '.hud-field-property'),
      el(
        'div.hud-clock',
        {},
        el('span.hud-clock-face', { id: 'hud-clock' }),
        el('span.hud-clock-sub', { id: 'hud-elapsed' }),
      ),
      el('div.hud-purse', {}, el('span.hud-coin', { text: '●' }), el('span.hud-money', { id: 'hud-money' })),
      field('hud.station', 'hud-station'),
      field('hud.progress', 'hud-progress'),
      field('hud.marcos', 'hud-marcos'),
      field('hud.instrument', 'hud-instrument'),
    ),
    el(
      'div.hud-actions',
      {},
      el('button.btn.hud-btn', { type: 'button', 'data-i18n': 'shop.open', onclick: () => onShop?.() }),
      // Two labels, one shown: "Serviços disponíveis" alone is a third of a
      // phone's width, and the phone's bar has to fit on one row.
      el(
        'button.btn.hud-btn',
        { type: 'button', onclick: () => onJobs?.() },
        el('span.hud-btn-long', { 'data-i18n': 'picker.title' }),
        el('span.hud-btn-short', { 'data-i18n': 'picker.short' }),
      ),
      musicButton(),
      soundButton(),
    ),
  );

  // The status strip scrolls sideways when it does not fit, with no scrollbar.
  // A mouse wheel only scrolls vertically, so turn that into sideways here, or
  // a mouse user has no way to reach the last fields.
  const strip = bar.querySelector('.hud-scroll');
  strip.addEventListener(
    'wheel',
    (ev) => {
      if (strip.scrollWidth <= strip.clientWidth || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
      strip.scrollLeft += ev.deltaY;
      ev.preventDefault();
    },
    { passive: false },
  );

  /**
   * Music on or off, separately from the sound.
   *
   * `audio.setMusic` existed from the start with nothing to call it, which did
   * not matter while the "music" was a two-note drone. With a soundtrack it
   * does: a classroom that wants to hear the chimes and footsteps — which carry
   * information — without four pieces of music over them now has the switch.
   * The birds go with it, since `audio.js` counts them as part of the score.
   */
  function musicButton() {
    const btn = el('button.btn.hud-btn.hud-sound.hud-music', {
      type: 'button',
      'aria-label': t('hud.music'),
      title: t('hud.music'),
      'data-i18n-title': 'hud.music',
      'data-i18n-aria': 'hud.music',
      onclick: () => {
        audio?.setMusic(!audio.musicOn);
        paint();
      },
    });
    const paint = () => {
      const on = audio ? audio.musicOn : true;
      btn.textContent = '♫';
      btn.classList.toggle('is-off', !on);
      btn.setAttribute('aria-pressed', String(!on));
    };
    paint();
    return btn;
  }

  /**
   * Mute. `audio.setMuted` has persisted under its own key since it was
   * written, with nothing to call it — which in a shared classroom means the
   * game simply cannot be silenced.
   */
  function soundButton() {
    const btn = el('button.btn.hud-btn.hud-sound', {
      type: 'button',
      'aria-label': t('hud.sound'),
      title: t('hud.sound'),
      // Re-read on a language switch; set once, they stayed in the language
      // the game was opened in.
      'data-i18n-title': 'hud.sound',
      'data-i18n-aria': 'hud.sound',
      onclick: () => {
        audio?.setMuted(!audio.muted);
        paint();
      },
    });
    const paint = () => {
      const on = audio ? !audio.muted : true;
      btn.textContent = on ? '♪' : '×';
      btn.classList.toggle('is-off', !on);
      btn.setAttribute('aria-pressed', String(!on));
    };
    paint();
    return btn;
  }

  /**
   * Batch measuring, shown only while a station is set up and the VISADA tool
   * is live. It sits over the map rather than in the top bar because it acts on
   * what is in front of the player, not on the campaign.
   */
  const batchBtn = el('button.btn.btn-primary.batch-btn', {
    type: 'button',
    'data-i18n': 'sight.measureAll',
    onclick: () => onBatch?.(),
  });
  /**
   * Two survey-practice switches, beside the action they affect.
   *
   * Two-face is per-sight and optional on purpose: a rushed single-face survey
   * stays possible. Collimation cancels between the ré and the vantes when both
   * are read on the same faces — the ré takes the faces active at setup — and
   * switching mid-station mixes them, which brings it back. Making that visible
   * is the teaching.
   */
  const toggle = (key, labelKey, titleKey) => {
    const btn = el('button.btn.chip-toggle', {
      type: 'button',
      'data-setting': key,
      title: t(titleKey),
      onclick: () => onToggleSetting?.(key),
    });
    btn.textContent = t(labelKey);
    return btn;
  };

  const twoFaceBtn = toggle('twoFace', 'settings.twoFace', 'settings.twoFaceHelp');
  const gonBtn = toggle('angleFormat', 'settings.gon', 'settings.gonHelp');

  const batchBar = el('div.field-actions', { hidden: true }, twoFaceBtn, batchBtn, gonBtn);
  root.append(batchBar);

  /**
   * The roteiro, with a header you can fold it into.
   *
   * On a 1024 px tablet it covers a quarter of the play area, and a touch
   * screen has no cursor to reveal that the panel is why a tap did nothing —
   * the taps just vanish. The ≤720 px rule hides it outright, which is right
   * for a phone and wrong for a tablet in landscape, where the roteiro is
   * exactly the thing a student is following.
   *
   * So: a real button, folding it to its title bar. Collapsed by default where
   * the pointer is coarse, open everywhere else.
   */
  const checklistToggle = el('button.checklist-toggle', {
    type: 'button',
    'aria-expanded': 'true',
    onclick: () => setChecklistOpen(!checklistOpen),
  }, el('span', { 'data-i18n': 'tutorial.title' }), el('span.checklist-caret', { text: '▾' }));

  const checklist = el('aside.checklist', {}, checklistToggle, el('ol.checklist-items'));

  let checklistOpen = !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

  function setChecklistOpen(on, notify = true) {
    checklistOpen = on;
    checklist.classList.toggle('is-collapsed', !on);
    checklistToggle.setAttribute('aria-expanded', String(on));
    checklistToggle.querySelector('.checklist-caret').textContent = on ? '▾' : '▸';
    // Not on the initial lay-out: that is not a change of state, and firing it
    // there calls back into a module that is still being evaluated.
    if (notify) onChecklistToggle?.();
  }

  root.append(bar, checklist);
  setChecklistOpen(checklistOpen, false);

  const byId = (id) => bar.querySelector(`#${id}`);

  /**
   * The purse, tweened rather than snapped.
   *
   * `update()` fires on every state change, most of which do not touch money at
   * all — so the tween only starts when the value actually moved, and a payment
   * arriving mid-tween restarts it from wherever the animation currently is
   * rather than stacking a second `requestAnimationFrame` loop on top.
   */
  let lastMoney = null;
  let moneyRaf = null;
  function animateMoney(node, from, to, ms = 500) {
    if (moneyRaf) cancelAnimationFrame(moneyRaf);
    const start = performance.now();
    node.classList.add('hud-money-up');
    const step = (now) => {
      const k = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      node.textContent = num(from + (to - from) * eased, 0);
      if (k < 1) {
        moneyRaf = requestAnimationFrame(step);
      } else {
        moneyRaf = null;
        node.classList.remove('hud-money-up');
      }
    };
    moneyRaf = requestAnimationFrame(step);
  }

  return {
    update(view) {
      const { parcel, service, station, progress, inventory, difficulty, money = 0 } = view;

      const property = byId('hud-property');
      property.textContent = parcel ? `${parcel.propertyName} — ${parcel.owner}` : t('common.none');
      property.title = property.textContent;
      byId('hud-clock').textContent = clockFor(service?.elapsedMs ?? 0);
      byId('hud-elapsed').textContent = service ? fmtDuration(service.elapsedMs) : '0:00';
      const moneyNode = byId('hud-money');
      if (lastMoney == null || money === lastMoney) {
        moneyNode.textContent = num(money, 0);
      } else {
        animateMoney(moneyNode, lastMoney, money);
      }
      lastMoney = money;
      byId('hud-station').textContent = station
        ? station.mode === 'free'
          ? t('caderneta.freeStation')
          : t('caderneta.over', { id: station.overId })
        : t('hud.noStation');
      byId('hud-progress').textContent = progress ? `${progress.done}/${progress.total}` : '—';
      byId('hud-marcos').textContent = String(inventory?.marcos ?? 0);
      byId('hud-instrument').textContent = specOf(getInstrument(inventory?.instrument));

      // Only difícil runs a clock the player can lose to.
      bar.classList.toggle('is-timed', Boolean(difficulty?.timeLimit));
    },

    /**
     * The clock alone, called from the loop.
     *
     * `update()` runs on state changes, which is the wrong cadence for a
     * running clock — it would sit still and then jump whenever something else
     * happened. This touches two text nodes and a class, and nothing else.
     *
     * @param {object} [clock] from `service.clock()`; on a timed job the
     *        subtitle counts DOWN and the widget changes colour, because time
     *        remaining is the number that matters and elapsed time is not.
     */
    tick(elapsedMs, clock = null) {
      const face = clockFor(elapsedMs);
      const node = byId('hud-clock');
      if (node && node.textContent !== face) node.textContent = face;

      const sub = byId('hud-elapsed');
      const text = clock?.timed
        ? clock.remainingMs >= 0
          ? `− ${fmtDuration(clock.remainingMs)}`
          : `+ ${fmtDuration(clock.overtimeMs)}`
        : fmtDuration(elapsedMs);
      if (sub && sub.textContent !== text) sub.textContent = text;

      const widget = bar.querySelector('.hud-clock');
      if (widget) {
        const level = clock?.timed ? clock.level : 'ok';
        if (widget.dataset.level !== level) widget.dataset.level = level;
      }
    },

    /**
     * Show or hide the batch-measure button.
     *
     * Locked (rather than hidden) once a station is up but the manual-sight
     * quota is unmet, so the player can see the reward for doing it by hand.
     * Hidden outright when the difficulty has no batch measuring at all: that
     * lock can never open, and showing it would only promise something that is
     * never coming. The two toggles beside it stay either way — they are survey
     * practice, not a convenience.
     */
    setBatch({ visible = false, batch = true, unlocked = false, twoFace = false, gon = false } = {}) {
      batchBar.hidden = !visible;
      batchBtn.hidden = !batch;
      batchBtn.disabled = !unlocked;
      batchBtn.title = unlocked ? t('sight.measureAll') : t('sight.measureAllLocked');
      batchBtn.textContent = t('sight.measureAll');

      twoFaceBtn.classList.toggle('is-on', twoFace);
      twoFaceBtn.textContent = t('settings.twoFace');
      twoFaceBtn.setAttribute('aria-pressed', String(twoFace));

      gonBtn.classList.toggle('is-on', gon);
      gonBtn.textContent = t(gon ? 'settings.gon' : 'settings.dms');
      gonBtn.setAttribute('aria-pressed', String(gon));
    },

    setChecklist(items) {
      const list = clear(checklist.querySelector('.checklist-items'));
      for (const item of items) {
        list.append(
          el(
            `li.checklist-item${item.done ? '.is-done' : ''}${item.active ? '.is-active' : ''}`,
            {},
            el('span.check-mark', { text: item.done ? '✓' : item.active ? '▸' : '·' }),
            el('span', { text: t(item.key) }),
          ),
        );
      }
    },

    setArea(area) {
      // Shown once the ring closes, as a running total the player can sanity-check.
      let node = bar.querySelector('#hud-area');
      if (!area) {
        node?.parentElement?.remove();
        return;
      }
      if (!node) {
        const f = el('div.hud-field', {}, el('span.hud-label', { 'data-i18n': 'hud.area' }), el('span.hud-value', { id: 'hud-area' }));
        bar.append(f);
        node = f.querySelector('#hud-area');
        f.querySelector('.hud-label').textContent = t('hud.area');
      }
      node.textContent = `${num(area.m2, 2)} m² (${num(area.hectares, 4)} ha)`;
    },

    toggleChecklist(on) {
      checklist.hidden = !on;
    },

    /** Fold the roteiro away — used when the session turns out to be touch. */
    collapseChecklist() {
      setChecklistOpen(false);
    },
  };
}
