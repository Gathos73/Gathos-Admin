import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);
async function load(path, dependencies = {}) {
  const compiled = ts.transpileModule(await readFile(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const loaded = { exports: {} };
  new Function('module', 'exports', 'require', compiled)(loaded, loaded.exports, name => dependencies[name] ?? require(name));
  return loaded.exports;
}
function find(node, predicate) {
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
  if (!node?.props) return undefined;
  return predicate(node) ? node : find(node.props.children, predicate);
}
const { CATALOG_CONFIGS } = await load('../lib/catalog-resources.ts');
async function form(mode, initialRecord) {
  const slots = [];
  let cursor = 0;
  const { RecordForm } = await load('../components/record-form.tsx', {
    react: { Fragment: Symbol.for('react.fragment'), useMemo: fn => fn(), useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
    } },
    '../lib/readonly-fields': {}, './readonly-item-list': {}, './relation-field': { RelationField: 'RelationField' },
    './markdown-field': { MarkdownField: 'MarkdownField' },
  });
  const submissions = [];
  const render = () => { cursor = 0; return RecordForm({ config: CATALOG_CONFIGS.plans, mode, initialRecord,
    onSubmit: async payload => { submissions.push(payload); } }); };
  const change = (name, value) => {
    const input = find(render(), node => node.type === 'input' && node.props.name === name);
    assert.ok(input, `Missing ${name}`);
    input.props.onChange({ target: { value, checked: value } });
  };
  const submit = async () => { await render().props.onSubmit({ preventDefault() {} }); };
  return { render, change, submit, submissions };
}

test('plan description Markdown survives edits verbatim and empty descriptions become null', async () => {
  const editor = await form('edit', { id: 'plan', code: 'pro', display_name: 'Pro', price_minor: 1900,
    currency: 'USD', billing_interval: 'month', description: 'Existing text' });
  const markdown = '    code sample\n\n**Bold**  \nSecond line\n\n- Feature';
  const field = find(editor.render(), node => node.type === 'MarkdownField');
  assert.equal(field.props.value, 'Existing text');
  field.props.onChange(markdown);
  await editor.submit();
  assert.equal(editor.submissions.at(-1).description, markdown);
  find(editor.render(), node => node.type === 'MarkdownField').props.onChange('   \n');
  await editor.submit();
  assert.equal(editor.submissions.at(-1).description, null);
});

test('create form hides priority fields by default, validates enabled configuration and submits full price', async () => {
  const editor = await form('create');
  editor.change('code', 'pro'); editor.change('display_name', 'Pro');
  editor.change('price_minor', '1900');
  assert.equal(find(editor.render(), node => node.type === 'details'), undefined);
  editor.change('priority_plan', true);
  assert.ok(find(editor.render(), node => node.type === 'details' && node.props.open));
  await editor.submit();
  assert.equal(editor.submissions.length, 0);
  assert.ok(find(editor.render(), node => node.props.id === 'priority_dodo_product_id-error'));
  editor.change('priority_price_minor', '2400');
  editor.change('priority_dodo_product_id', 'pdt_priority');
  editor.change('priority_queue_weight', '4');
  await editor.submit();
  assert.equal(editor.submissions.length, 1);
  assert.equal(editor.submissions[0].priority_plan, true);
  assert.equal(editor.submissions[0].priority_price_minor, 2400);
  assert.equal(editor.submissions[0].priority_dodo_product_id, 'pdt_priority');
});

test('disabling priority hides configuration and submits only the toggle, preserving purchased configuration', async () => {
  const editor = await form('edit', { code: 'pro', display_name: 'Pro', priority_plan: true,
    priority_price_minor: 2400, priority_dodo_product_id: 'pdt_priority', priority_queue_weight: 4 });
  assert.ok(find(editor.render(), node => node.type === 'details'));
  editor.change('priority_plan', false);
  assert.equal(find(editor.render(), node => node.type === 'details'), undefined);
  await editor.submit();
  assert.deepEqual(editor.submissions, [{ priority_plan: false }]);
  editor.change('priority_plan', true);
  assert.equal(find(editor.render(), node => node.props.name === 'priority_price_minor').props.value, '2400');
});
