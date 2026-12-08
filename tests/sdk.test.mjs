import {test} from 'node:test';
import {deepEqual, equal} from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {Document, validate} from '../dist/index.js';

for (const [directory, positives] of [['composed-twin',new Set(['core-only.json','staging-site.json'])],['staging-exchange',new Set(['staging-area.json'])]]) {
  for (const name of readdirSync(new URL(`../fixtures/${directory}/`,import.meta.url)).filter(x => x.endsWith('.json'))) {
    test(`${directory}/${name}`, () => equal(validate(readFileSync(new URL(`../fixtures/${directory}/${name}`,import.meta.url),'utf8')).errors.length === 0,positives.has(name)));
  }
}

test('duplicates and unsupported versions', () => {
  equal(validate('{"foo":1,"\\u0066oo":2}').errors[0].code,'json.invalid');
  equal(validate('{"format":"ORBIT-COMPOSED-TWIN","specificationVersion":"0.3.0"}').errors[0].code,'version.unsupported');
});

test('resolve and inspect isolated records', () => {
  const doc = new Document(readFileSync(new URL('../fixtures/composed-twin/staging-site.json',import.meta.url),'utf8'));
  const result = doc.inspect();
  deepEqual(result.positions[0].eastNorthMetres,[499996,4500003]);
  equal(result.precedence[0].lagBasis,'working');
  const record = doc.resolve('entities','urn:example:record:crane-pad');
  record.name = 'Modified';
  equal(doc.resolve('entities',record.id).name,'Crane pad');
});
