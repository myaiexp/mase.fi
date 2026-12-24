// @vitest-environment jsdom
// <base-text-fit> in a browser without Intl.Segmenter, where pretext throws: the
// library still loads, and the element shows its full text instead of nothing.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { installTextFitHooks, mountText } from './text-fit-test-helpers.js';

const { Segmenter } = Intl;
// Registered before installTextFitHooks imports the component, so its modules
// evaluate without the API too.
beforeAll(() => { Reflect.deleteProperty(Intl, 'Segmenter'); });
afterAll(() => { Object.assign(Intl, { Segmenter }); });
installTextFitHooks();

const LONG = 'word '.repeat(100).trim();

describe('base-text-fit without Intl.Segmenter', () => {
  it('paints the full text in every mode and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const mode of ['fit', 'wrap', 'justify']) {
      const { el, textEl } = await mountText(LONG, { mode, lines: '2' });
      expect(textEl.textContent).toBe(LONG);
      expect(el.title).toBe(LONG);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/cannot measure text/);
    warn.mockRestore();
  });

  it.each(['fit', 'wrap', 'justify'])('mode=%s leaves whitespace and wrapping to the browser', async (mode) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { textEl } = await mountText('\n    two\n    words\n  ', { mode });
    expect(textEl.style.whiteSpace).toBe('normal');
    warn.mockRestore();
  });

  it('does not stop the rest of the library from registering', async () => {
    await import('../index.js');
    expect(customElements.get('base-context-menu')).toBeDefined();
  });

  it('follows a text change', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el, textEl } = await mountText('before');
    el.textContent = 'after';
    await vi.waitFor(() => expect(textEl.textContent).toBe('after'));
    warn.mockRestore();
  });
});
