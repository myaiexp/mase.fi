// @vitest-environment jsdom
// <base-select> attributes changed after connect: searchable, size, placeholder
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createSelect, getTrigger, typeQuery, visibleLabels } from './select-test-helpers.js';
import { $shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./select.js');
});

afterEach(() => { document.body.innerHTML = ''; });

const OPTIONS = [{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }];

describe('base-select attribute changes after connect', () => {
  it('searchable swaps the button for a filtering input and back, keeping the selection', () => {
    const el = createSelect({ options: OPTIONS, value: 'b' });
    expect(getTrigger(el).tagName).toBe('BUTTON');

    el.setAttribute('searchable', '');
    expect(getTrigger(el).tagName).toBe('INPUT');
    expect(getTrigger(el).value).toBe('Banana');
    el.open();
    typeQuery(el, 'app');
    expect(visibleLabels(el)).toEqual(['Apple']);
    el.close();

    el.removeAttribute('searchable');
    expect(getTrigger(el).tagName).toBe('BUTTON');
    expect(getTrigger(el).textContent).toBe('Banana');
    expect(visibleLabels(el)).toEqual(['Apple', 'Banana']);
  });

  it('size switches the small style on and off', () => {
    const el = createSelect({ options: OPTIONS });
    const small = () => [getTrigger(el), $shadow('.sizer', el)].map((part) => part.classList.contains('sm'));
    expect(small()).toEqual([false, false]);
    el.setAttribute('size', 'sm');
    expect(small()).toEqual([true, true]);
    el.removeAttribute('size');
    expect(small()).toEqual([false, false]);
  });

  it('placeholder updates the trigger and the sizer', () => {
    const el = createSelect({ options: OPTIONS, placeholder: 'Pick' });
    el.setAttribute('placeholder', 'Pick a fruit');
    expect(getTrigger(el).textContent).toBe('Pick a fruit');
    expect([...$shadow('.sizer', el).children].map((s) => s.textContent)).toEqual(['Apple', 'Banana', 'Pick a fruit']);
  });

  // It repeats every option label, which a screen reader would read out.
  it('the sizer is hidden from assistive technology', () => {
    expect($shadow('.sizer', createSelect({ options: OPTIONS })).getAttribute('aria-hidden')).toBe('true');
  });
});
