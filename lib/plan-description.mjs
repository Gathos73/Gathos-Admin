import { createElement } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

// Keep this renderer and plan-description.css identical in admin and landing.
// Raw HTML is intentionally disabled; react-markdown also filters unsafe URLs.
export function PlanDescription({ children }) {
  return createElement('div', { className: 'plan-description' },
    createElement(Markdown, { remarkPlugins: [remarkGfm, remarkBreaks], skipHtml: true }, children ?? ''));
}
