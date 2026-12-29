import { describe, expect, it } from 'vitest';
import { dishKind } from '../src/lib/dishKind';

const kind = (title: string, categories: string[] = [], tags: string[] = []) => dishKind({ title, categories, tags });

describe('dishKind', () => {
  it.each([
    ['Kippensoep met groenten', 'soup'],
    ['Bananenpannenkoeken', 'pancake'],
    ['Pasta pesto met kerstomaat', 'pasta'],
    ['Ovenschotel met kip en spinazie', 'oven'],
    ['Classic Banana Bread', 'bread'],
    ['Crème brûlée-ijs', 'dessert'],
    ['Zalm uit de oven', 'fish'],
    ['Boerenkoolstamppot met rookworst', 'curry'],
    ['Appeltaart', 'cake'],
  ])('%s → %s', (title, expected) => expect(kind(title)).toBe(expected));

  it('uses categories and tags when the title says nothing', () => {
    expect(kind('Oma’s favoriet', ['Soepen'])).toBe('soup');
    expect(kind('Oma’s favoriet', [], ['vegetarisch'])).toBe('vegetable');
  });

  it('does not find short words inside other words', () => {
    expect(kind('Prei uit de pan')).toBe('other');
    expect(kind('')).toBe('other');
  });
});
