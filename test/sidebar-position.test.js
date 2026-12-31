import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
const key = 'dsh-deepseek-web.sidebar-position';
const panel = 'sidebar.panellist:deepseek-web';
const tick = () => new Promise(resolve => setImmediate(resolve));
const expandedKey = 'dsh-deepseek-web.sidebar-list';

// Use the actual browser entry point and registered components. The lightweight
// React stand-in records element trees and external-store subscriptions; no DSH
// runtime or actual DeepSeek requests are needed for these regression checks.
function setup({ values = new Map(), unavailable = false, supportsPanel = true, fetch } = {}) {
  const events = new Map(), disposers = [], requests = [];
  let saved = null;
  const slots = new Map(), selected = [];
  const React = {
    Component: class { constructor(props) { this.props = props; } },
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: props || {}, children }; },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}]; },
    useRef(current) { return { current }; },
    useEffect() {},
    useSyncExternalStore(subscribe, snapshot) { return snapshot(); },
  };
  function checkedStorage() { if (unavailable) throw new Error('storage blocked'); }
  let module;
  const window = {
    addEventListener(name, handler) { events.set(name, handler); },
    removeEventListener(name, handler) { if (events.get(name) === handler) events.delete(name); },
    async fetch(path, init) {
      assert.equal(path, '/deepseek-web/sidebar-preference');
      requests.push(init.method);
      if (fetch) return fetch(init);
      if (init.method === 'POST') saved = JSON.parse(init.body).position;
      return Response.json({ ok: true, position: saved });
    },
    localStorage: {
      getItem(name) { checkedStorage(); return values.get(name) ?? null; },
      setItem(name, value) { checkedStorage(); values.set(name, value); },
      removeItem(name) { checkedStorage(); values.delete(name); },
    },
    __ModuleLoader__: { load(definition) { module = definition.factory(name => name === 'react' ? React : {}); } },
  };
  vm.runInNewContext(source, { window, console, document: { createElement: () => ({ setAttribute() {} }), head: { appendChild() {} } } });
  module.apply({
    locale: { register() { return () => {}; }, bind() { return null; }, getSnapshot() { return 'zh'; }, subscribe() { return () => {}; } },
    get(name) { return name === 'layout' ? { selectPanel(key) { selected.push(key); } } : null; },
    slots: {
      inject(name, register) {
        if (name === 'sidebar.panellist' && !supportsPanel) return () => {};
        return register();
      },
      register(meta, component) {
        const id = meta.name + ':' + (meta.id || meta.key);
        assert.ok(!slots.has(id), 'duplicate slot: ' + id);
        slots.set(id, component);
        return () => slots.delete(id);
      },
    },
    effect(fn) { disposers.push(fn()); },
  });
  function component(name, props = {}) {
    const wrapper = slots.get(name);
    assert.ok(wrapper);
    const element = new wrapper(props).render();
    return element.type(element.props);
  }
  function all(node, fn) {
    if (!node || typeof node !== 'object') return [];
    return [...(fn(node) ? [node] : []), ...node.children.flatMap(child => all(child, fn))];
  }
  const settings = () => component('settings.section:deepseek-web');
  const footer = wide => component('sidebar.footer.action:deepseek-web-list', { wide });
  const picker = () => all(settings(), node => node.props.id === 'dsweb-sidebar-position')[0];
  const change = async value => {
    picker().props.onChange({ target: { value } });
    await tick();
  };
  const button = wide => all(footer(wide), node => node.props.className === 'dsweb-footer-action dsweb-group-toggle')[0];
  const dialog = () => all(footer(true), node => node.type.name === 'DeleteConversationDialog')[0];
  return { slots, selected, settings, picker, change, button, dialog, events, requests, all,
    dispose() { for (const fn of disposers) fn(); } };
}

test('exactly one entry or none; hiding keeps the library, chat, dialogs and expansion intact', async () => {
  const values = new Map();
  const app = setup({ values });
  await tick();
  assert.equal(app.picker().props.value, 'panel');
  assert.ok(app.slots.has(panel));
  assert.equal(app.button(true), undefined);
  await app.change('list');
  assert.ok(!app.slots.has(panel));
  assert.ok(app.button(false));
  app.button(true).props.onClick();
  assert.equal(values.get(expandedKey), '1');
  const dialog = app.dialog().type;
  await app.change('hidden');
  assert.equal(app.button(false), undefined);
  assert.equal(app.button(true), undefined);
  assert.equal(app.dialog().type, dialog);
  assert.ok(!app.slots.has(panel));
  assert.equal(values.get(key), 'hidden');
  assert.ok(app.slots.has('main:deepseek-web-chat'));
  assert.ok(app.slots.has('main:deepseek-web'));
  assert.ok(app.slots.has('conversation.input.left:deepseek-web-session-probe'));
  app.all(app.settings(), node => node.type === 'button' && node.children.includes('浏览与导入会话'))[0].props.onClick();
  assert.deepEqual(app.selected, ['deepseek-web']);
  await app.change('list');
  assert.equal(app.button(true).props['aria-expanded'], 'true');
  await app.change('panel');
  assert.ok(app.slots.has(panel));
  app.dispose();
  assert.ok(!app.slots.has(panel));
  assert.equal(app.events.size, 0);
});

test('migration keeps an expanded list or an explicitly hidden footer without writing on startup', async () => {
  const values = new Map([[expandedKey, '1']]);
  const app = setup({ values });
  await tick();
  assert.equal(app.picker().props.value, 'list');
  app.button(true).props.onClick();
  await app.events.get('focus')();
  assert.equal(app.button(true).props['aria-expanded'], 'false');
  values.set('dsh-deepseek-web.sidebar-visible', '0');
  const hidden = setup({ values });
  await tick();
  assert.equal(hidden.picker().props.value, 'hidden');
  assert.deepEqual(hidden.requests, ['GET']);
  const older = setup({ supportsPanel: false, unavailable: true });
  await tick();
  assert.ok(older.button(true));
  await older.change('hidden');
  assert.equal(older.button(true), undefined);
});

test('other windows only read on storage and focus; a slow read cannot undo a local selection', async () => {
  let position = 'hidden', delay;
  const app = setup({ unavailable: true, fetch(init) {
    if (init.method === 'POST') position = JSON.parse(init.body).position;
    const response = Response.json({ position });
    return delay && init.method === 'GET' ? delay.then(() => response) : response;
  } });
  await tick();
  assert.equal(app.picker().props.value, 'hidden');
  position = 'panel';
  await app.events.get('storage')({ key, newValue: position });
  await tick();
  assert.ok(app.slots.has(panel));
  position = 'list';
  await app.events.get('focus')();
  assert.ok(app.button(false));
  assert.deepEqual(app.requests, ['GET', 'GET', 'GET']);
  let release;
  delay = new Promise(resolve => { release = resolve; });
  const stale = app.events.get('focus')();
  await app.change('hidden');
  release();
  await stale;
  assert.equal(app.picker().props.value, 'hidden');
  assert.equal(app.requests.filter(method => method === 'POST').length, 1);
});

test('old Host uses browser storage; a failed current-Host write rolls back visibly', async () => {
  const values = new Map();
  const old = setup({ values, fetch: () => Response.json({}, { status: 404 }) });
  await tick();
  await old.change('hidden');
  assert.equal(values.get(key), 'hidden');
  const current = setup({ values, fetch: init => init.method === 'GET'
    ? Response.json({ position: 'panel' }) : Response.json({}, { status: 500 }) });
  await tick();
  await current.change('list');
  assert.equal(current.picker().props.value, 'panel');
  assert.ok(current.slots.has(panel));
  assert.equal(current.button(true), undefined);
  assert.ok(current.all(current.settings(), n => n.children.includes('未能保存入口位置，请重试。')).length);
});
