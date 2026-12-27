// @vitest-environment jsdom
// <base-text-fit> in a browser without Intl.Segmenter (Firefox before 125): the library
// loads, and the ellipsis is still cut to fit.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { installTextFitHooks, mountText } from './text-fit-test-helpers.js';

const { Segmenter } = Intl;
// Registered before installTextFitHooks imports the component, so its modules
// evaluate without the API too.
beforeAll(() => { Reflect.deleteProperty(Intl, 'Segmenter'); });
afterAll(() => { Object.assign(Intl, { Segmenter }); });
installTextFitHooks();

describe('base-text-fit without Intl.Segmenter', () => {
  // 200px holds 25 characters.
  it.each(['fit', 'wrap', 'justify'])('mode=%s still ends cut text with an ellipsis', async (mode) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { textEl } = await mountText('A'.repeat(60), { mode, lines: '1' });
    expect(textEl.textContent).toBe('A'.repeat(24) + '…');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not halve an emoji', async () => {
    const { textEl } = await mountText('A'.repeat(23) + '😀' + 'A'.repeat(30));
    expect(textEl.textContent).toBe('A'.repeat(23) + '…');
  });

  it('does not stop the rest of the library from registering', async () => {
    await import('../index.js');
    expect(customElements.get('base-context-menu')).toBeDefined();
  });
});
