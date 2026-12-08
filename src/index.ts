import {readFileSync, readdirSync} from 'node:fs';
import {Ajv2020} from 'ajv/dist/2020.js';
import {default as plugins} from 'ajv-formats';
import {visit} from 'jsonc-parser';
import {checkStaging, checkTwin} from './rules.js';
import type {Diagnostic, Entity, Identified, OrbitData, Staging, Twin} from './types.js';

export type {Diagnostic, Entity, Identified, OrbitData, Staging, Twin} from './types.js';

const directory = new URL('../schemas/', import.meta.url);
const ajv = new Ajv2020({strict: false});
const addFormats = plugins as unknown as (instance: Ajv2020) => void;
addFormats(ajv);
const load = (name: string) => JSON.parse(readFileSync(new URL(name,directory),'utf8'));
for (const name of readdirSync(directory)) {
  if (name.endsWith('.schema.json') && !name.startsWith('staging-')) ajv.addSchema(load(name));
}
const validators = {
  staging: ajv.compile(load('staging-exchange-0.1.0.schema.json')),
  twin: ajv.getSchema('urn:open-orbit:schema:0.2.0-draft.1:twin')!,
};

function decode(text: string): unknown {
  const value: unknown = JSON.parse(text);
  const members: Set<string>[] = [];
  visit(text, {
    onObjectBegin: () => { members.push(new Set()); },
    onObjectEnd: () => { members.pop(); },
    onObjectProperty: (name) => {
      const scope = members.at(-1)!;
      if (scope.has(name)) throw new Error(`Duplicate JSON member: ${name}`);
      scope.add(name);
    },
  });
  return value;
}

export function validate(text: string): {document: OrbitData | null; errors: Diagnostic[]} {
  let value: unknown;
  try { value = decode(text); }
  catch (error) { return {document: null, errors: [{code:'json.invalid',pointer:'',message:String(error)}]}; }
  const marker = value as Partial<Twin & Staging> | null;
  const mode = marker?.profile === 'ORBIT-PROFILE-STAGING' && marker.version === '0.1.0' ? 'staging'
    : marker?.format === 'ORBIT-COMPOSED-TWIN' && marker.specificationVersion === '0.2.0-draft.1' ? 'twin' : null;
  if (!mode) return {document:null, errors:[{code:'version.unsupported',pointer:'',message:'Expected Staging Exchange 0.1.0 or composed twin 0.2.0-draft.1.'}]};
  const schema = validators[mode];
  if (!schema(value)) return {document:null, errors:(schema.errors ?? []).map(error => ({
    code:`schema.${error.keyword}`, pointer:error.instancePath, message:error.message ?? 'Invalid document.',
  }))};
  const errors: Diagnostic[] = [];
  const report = (pointer:string, code:string, message:string) => { errors.push({pointer,code,message}); };
  if (mode === 'twin') checkTwin(value as Twin,report);
  else checkStaging(value as Staging,report);
  return {document:errors.length ? null : value as OrbitData,errors};
}

export class OrbitValidationError extends Error {
  constructor(readonly diagnostics: Diagnostic[]) { super(diagnostics[0].message); }
}

function pick(row: Entity, fields: string[]) {
  return Object.fromEntries(fields.map(field => [field, row[field]]));
}

export class Document {
  private readonly data: OrbitData;
  constructor(text: string) {
    const result = validate(text);
    if (!result.document) throw new OrbitValidationError(result.errors);
    this.data = result.document;
  }
  get value(): OrbitData { return structuredClone(this.data); }
  resolve(collection: 'sources'|'entities'|'relationships'|'assets'|'activities', ident: string): Identified | undefined {
    const categories = this.data as unknown as Partial<Record<typeof collection, Identified[]>>;
    return structuredClone(categories[collection]?.find(row => row.id === ident));
  }
  inspect() {
    const doc = this.data;
    if ('profile' in doc) return {version: doc.version, profile: doc.profile,
      sourceIds: doc.sources.map(row => row.id).sort(), assetIds:doc.assets.map(row => row.id).sort(),
      activityIds:doc.activities.map(row => row.id).sort(), precedence:structuredClone(doc.precedence)};
    const entities = [...doc.entities].sort((left,right) => left.id < right.id ? -1 : left.id === right.id ? 0 : 1);
    const counts: Record<string,number> = {};
    for (const row of entities) counts[row.kind] = (counts[row.kind] ?? 0) + 1;
    return structuredClone({version:doc.specificationVersion,twinId:doc.twinId,revision:doc.revision,
      modules:Object.keys(doc.modules).sort(),sourceIds:doc.sources.map(row => row.id).sort(),kindCounts:counts,
      positions:entities.filter(row => row.kind === 'position').map(row => pick(row,['id','target','frame','eastNorthMetres'])),
      precedence:entities.filter(row => row.kind === 'precedence').map(row => pick(row,['id','predecessor','successor','relation','lagMinutes','lagBasis'])),
      observations:entities.filter(row => row.kind === 'observation').map(row => pick(row,['id','target','phenomenonTime','recordedAt','result'])),
    });
  }
}
