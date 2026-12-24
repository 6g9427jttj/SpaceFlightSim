// Ship builder and options.
import { checkDesign, designStats, STARTER } from '../core/design.js';

const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const button = (label, onclick, props = {}) => element('button', { type: 'button', textContent: label, onclick, ...props });

export function createBuilder(catalog, { design, launch }) {
  const dialog = element('dialog', { className: 'sheetbox' });
  document.body.append(dialog);
  let parts = [];

  function render() {
    const problems = checkDesign(catalog, parts);
    const list = element('ol', { className: 'stack' }, ...parts.map((id, i) => element('li', {},
      element('span', { textContent: catalog.parts[id].name }),
      button('↑', () => move(i, -1), { disabled: i === 0, ariaLabel: 'Nach oben' }),
      button('↓', () => move(i, 1), { disabled: i === parts.length - 1, ariaLabel: 'Nach unten' }),
      button('✕', () => { parts.splice(i, 1); render(); }, { ariaLabel: 'Entfernen' }),
    )));
    const info = problems.length
      ? problems.map((p) => element('p', { className: 'problem', textContent: p }))
      : designStats(catalog, parts).map((s, i) => element('p', {
        textContent: `Stufe ${i + 1}: ${Math.round(s.deltaV)} m/s · Schub/Gewicht ${s.twr.toFixed(2)}` }));
    dialog.replaceChildren(
      element('h2', { textContent: 'Raketenbau' }),
      element('p', { textContent: 'Von oben nach unten. Ein Stufentrenner beginnt die darunterliegende Stufe.' }),
      element('div', { className: 'palette' }, ...Object.entries(catalog.parts).map(([id, p]) =>
        button(`+ ${p.name}`, () => { parts.push(id); render(); }))),
      list,
      ...info,
      element('div', { className: 'row' },
        button('Neuer Flug mit diesem Schiff', () => { dialog.close(); launch([...parts]); }, { disabled: problems.length > 0 }),
        button('Standardrakete', () => { parts = [...STARTER]; render(); }),
        button('Leeren', () => { parts = []; render(); }),
        button('Schließen', () => dialog.close())),
    );
  }
  function move(i, by) {
    [parts[i], parts[i + by]] = [parts[i + by], parts[i]];
    render();
  }

  return {
    open() {
      parts = [...design()];
      render();
      dialog.showModal();
    },
  };
}

export function createOptions({ actions, bindings, sound }) {
  const dialog = element('dialog', { className: 'sheetbox' });
  document.body.append(dialog);
  const codes = actions.map(([code]) => code);
  const show = (code) => code.replace(/^Key|^Digit/, '').replace('Arrow', 'Pfeil ').replace('Space', 'Leertaste');

  function render(waiting) {
    dialog.replaceChildren(
      element('h2', { textContent: 'Optionen' }),
      button(sound.muted ? 'Ton: aus' : 'Ton: an', () => { sound.toggle(); render(); }),
      element('h3', { textContent: 'Tastenbelegung' }),
      element('ol', { className: 'stack' }, ...actions.map(([code, label]) => element('li', {},
        element('span', { textContent: label }),
        button(waiting === code ? 'Taste drücken …' : show(bindings.keyFor(code)), () => listen(code))))),
      element('div', { className: 'row' },
        button('Standardtasten', () => { bindings.reset(); render(); }),
        button('Schließen', () => dialog.close())),
    );
  }
  let waitingFor = null;
  // On the window: re-rendering moves the focus out of the dialog.
  window.addEventListener('keydown', (e) => {
    if (!waitingFor || !dialog.open) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code !== 'Escape') bindings.set(waitingFor, e.code, codes);
    waitingFor = null;
    render();
  }, true);
  dialog.addEventListener('close', () => { waitingFor = null; });
  function listen(action) {
    waitingFor = action;
    render(action);
  }

  return { open() { render(); dialog.showModal(); } };
}
