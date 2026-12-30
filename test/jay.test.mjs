import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, generate, EXAMPLES } from '../public/jay.js';
import { checks, invalid } from '../public/design.js';

test('JAY reads room type, size, units and style', () => {
  assert.equal(read('cosy baby nursery').roomType, 'nursery');
  assert.equal(read('a bathroom with a shower').roomType, 'bathroom');
  assert.equal(read('home office for work from home').roomType, 'office');
  assert.equal(read('something nice').roomType, 'kitchen');
  assert.deepEqual(read('kitchen 4 by 3 metres').size, { w: 400, d: 300 });
  assert.deepEqual(read('kitchen 350x420cm').size, { w: 420, d: 350 });
  assert.deepEqual(read('office 12 by 10 feet').size, { w: 370, d: 300 });
  assert.equal(read('small bathroom').size, 'small');
  assert.equal(read('soft pink cosy nursery').style.name, 'soft pink');
  assert.equal(read('kitchen with budget $8,000').budget, 8000);
  assert.equal(read('kitchen, budget 12k').budget, 12000);
  assert.equal(read('kitchen with 4 stools and an island').wants.stools, 4);
  assert.equal(read('kitchen, no island').wants.island, false);
});

test('every example and many rough requests give a valid design with no problems', () => {
  const asks = [...EXAMPLES, 'kitchen', 'bathroom', 'nursery', 'office', 'tiny nursery', 'tiny bathroom', 'huge open plan kitchen with an island and 4 stools', '10 x 8 ft office with a sofa', '2.5 by 2 m bathroom with a bath and shower', 'luxury walnut office'];
  for (const a of asks) {
    const { design, reply } = generate(a);
    assert.equal(invalid(design), null, a);
    const problems = checks(design).filter(c => c.level === 'problem');
    assert.deepEqual(problems.map(p => p.text), [], a);
    assert.ok(design.items.length >= 4, a);
    assert.match(reply, /Estimated cost/);
  }
});

test('JAY respects wishes', () => {
  const k = generate('a 4.5 by 4 m kitchen with an island and 3 stools').design;
  assert.ok(k.items.some(i => i.ref === 'island'));
  assert.equal(k.items.filter(i => i.ref === 'stool').length, 3);
  assert.ok(!generate('kitchen with no island').design.items.some(i => i.ref === 'island'));
  assert.ok(generate('office with a standing desk').design.items.some(i => i.ref === 'desk-l'));
  const b = generate('bathroom with just a shower').design;
  assert.ok(b.items.some(i => i.ref === 'shower'));
  assert.match(generate('kitchen with an island, budget $2000').reply, /over your \$2,000 budget/);
});
