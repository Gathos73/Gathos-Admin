import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlanDescription } from '../lib/plan-description.mjs';

const render = text => renderToStaticMarkup(createElement(PlanDescription, null, text));

test('plan descriptions render rich formatting and preserve plain-text line breaks', () => {
  const html = render('### Included\n\n**Images** and *video*\nOn your terms\n\n- First\n- Second\n\n[Details](https://gathos.com)');
  assert.match(html, /<h3>Included<\/h3>/);
  assert.match(html, /<strong>Images<\/strong> and <em>video<\/em><br\/?>\nOn your terms/);
  assert.match(html, /<ul>\n<li>First<\/li>\n<li>Second<\/li>\n<\/ul>/);
  assert.match(html, /<a href="https:\/\/gathos.com">Details<\/a>/);
  assert.equal(render('Simple description'), '<div class="plan-description"><p>Simple description</p></div>');
  assert.equal(render(null), '<div class="plan-description"></div>');
});

test('tables and strikethrough render without executing embedded HTML or unsafe links', () => {
  const html = render('| Product | Limit |\n| --- | --- |\n| Image | 350 |\n\n~~Old~~\n\n<script>alert(1)</script>\n\n[Unsafe](javascript:alert%281%29)');
  assert.match(html, /<table>/);
  assert.match(html, /<td>350<\/td>/);
  assert.match(html, /<del>Old<\/del>/);
  assert.doesNotMatch(html, /<script|javascript:|alert\(1\)/);
});
