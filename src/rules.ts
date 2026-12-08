import type {Entity, Identified, Report, Staging, Twin} from './types.js';

const recordRules: Record<string, [string, Record<string, string[]>]> = {
  asset: ['CORE', {}], representation: ['GEOMETRY', {target: ['asset']}], frame: ['SPATIAL', {}],
  position: ['SPATIAL', {target: ['asset'], frame: ['frame']}], workspace: ['SPATIAL', {frame: ['frame']}],
  schedule: ['SCHEDULING', {}], calendar: ['SCHEDULING', {schedule: ['schedule']}], activity: ['SCHEDULING', {schedule: ['schedule']}],
  precedence: ['SCHEDULING', {predecessor: ['activity'], successor: ['activity'], calendar: ['calendar']}],
  'work-package': ['EXECUTION', {workspace: ['workspace'], activities: ['activity']}],
  constraint: ['EXECUTION', {target: ['work-package', 'workspace', 'activity']}],
  proposal: ['EXECUTION', {target: ['work-package', 'activity']}], decision: ['EXECUTION', {proposal: ['proposal']}],
  authorization: ['EXECUTION', {decision: ['decision']}],
  'state-assertion': ['STATE', {supersedes: ['state-assertion']}], resource: ['RESOURCES', {}],
  'resource-assignment': ['RESOURCES', {resource: ['resource'], target: ['activity', 'work-package']}],
  availability: ['RESOURCES', {resource: ['resource']}],
  observation: ['OBSERVATIONS', {target: ['asset', 'activity', 'work-package'], supersedes: ['observation']}],
  scenario: ['SIMULATION', {}], 'simulation-result': ['SIMULATION', {scenario: ['scenario']}],
};

class Graph {
  private readonly destinations = new Map<string, Set<string>>();

  add(from: string, to: string) {
    if (!this.destinations.has(from)) this.destinations.set(from, new Set());
    if (!this.destinations.has(to)) this.destinations.set(to, new Set());
    this.destinations.get(from)!.add(to);
  }

  hasCycle() {
    const inbound = new Map([...this.destinations.keys()].map(key => [key, 0]));
    for (const targets of this.destinations.values()) {
      for (const target of targets) inbound.set(target, inbound.get(target)! + 1);
    }
    const ready = [...inbound].filter(([, count]) => count === 0).map(([key]) => key);
    let checked = 0;
    while (ready.length) {
      const id = ready.pop()!;
      checked++;
      for (const target of this.destinations.get(id)!) {
        const count = inbound.get(target)! - 1;
        inbound.set(target, count);
        if (count === 0) ready.push(target);
      }
    }
    return checked < inbound.size;
  }
}

function unique(group: Set<string>, id: string, path: string, code: string, report: Report) {
  if (group.has(id)) report(path, code, `Repeated value: ${id}`);
  group.add(id);
}

function index<T extends Identified>(records: T[]) {
  return new Map(records.map(record => [record.id, record]));
}

function instant(text: unknown) {
  const value = text as string;
  const parts = /^(.*?)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)$/.exec(value)!;
  return BigInt(Date.parse(parts[1] + parts[3])) * 1000n + BigInt((parts[2] ?? '').padEnd(6, '0'));
}

function checkWindows(row: Entity, path: string, report: Report) {
  for (const key of ['window', 'proposedWindow']) {
    const interval = row[key] as {start: string; end: string} | undefined;
    if (interval && instant(interval.start) >= instant(interval.end)) report(`${path}/${key}`, 'time.window', 'Window start must precede end.');
  }
}

function checkFinite(document: unknown, report: Report) {
  const pending: [unknown, string][] = [[document, '']];
  while (pending.length) {
    const [value, path] = pending.pop()!;
    if (typeof value === 'number' && !Number.isFinite(value)) report(path, 'number.nonfinite', 'Numbers must be finite.');
    if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) pending.push([item, `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`]);
    }
  }
}

export function checkStaging(stage: Staging, report: Report) {
  for (const key of ['sources', 'assets', 'activities'] as const) {
    const ids = new Set<string>();
    stage[key].forEach((row, n) => unique(ids, row.id, `/${key}/${n}/id`, 'id.duplicate', report));
  }
  const sources = index(stage.sources), assets = index(stage.assets), activities = index(stage.activities);
  for (const [collection, kind] of [['assets', 'model'], ['activities', 'schedule']] as const) {
    const native = new Set<string>();
    stage[collection].forEach((row, n) => {
      const source = sources.get(row.source);
      if (!source) report(`/${collection}/${n}/source`, 'reference.unresolved', 'Unknown source.');
      else if (source.kind !== kind) report(`/${collection}/${n}/source`, 'reference.source-kind', `Expected ${kind}.`);
      unique(native, JSON.stringify([row.source, row.nativeId]), `/${collection}/${n}/nativeId`, 'id.duplicate', report);
    });
  }
  stage.stagingLinks.forEach((link, n) => {
    if (!assets.has(link.asset)) report(`/stagingLinks/${n}/asset`, 'reference.unresolved', 'Unknown asset.');
    if (!activities.has(link.activity)) report(`/stagingLinks/${n}/activity`, 'reference.unresolved', 'Unknown activity.');
  });
  const pairs = new Set<string>(), graph = new Graph();
  stage.precedence.forEach((edge, n) => {
    const path = `/precedence/${n}`, left = activities.get(edge.predecessor), right = activities.get(edge.successor);
    unique(pairs, JSON.stringify([edge.predecessor, edge.successor]), path, 'id.duplicate', report);
    if (!left || !right) report(path, 'reference.unresolved', 'Unknown precedence endpoint.');
    else if (left.source !== right.source) report(path, 'reference.schedule-scope', 'Schedule scopes differ.');
    else graph.add(left.id, right.id);
  });
  if (graph.hasCycle()) report('/precedence', 'dependency.cycle', 'Cyclic precedence.');
  checkFinite(stage, report);
}

export function checkTwin(twin: Twin, report: Report) {
  const entities = index(twin.entities), sources = index(twin.sources);
  const ids = new Set([twin.twinId]), revisions = new Set<string>(), native = new Set<string>();
  const precedence = new Graph(), contains = new Graph(), derived = new Graph();
  for (const collection of ['sources', 'entities', 'relationships'] as const) {
    twin[collection].forEach((row, n) => unique(ids, row.id, `/${collection}/${n}/id`, 'id.duplicate', report));
  }
  if (twin.revision === twin.previousRevision) report('/previousRevision', 'revision.self', 'Snapshot cannot supersede itself.');
  twin.sources.forEach((row, n) => unique(revisions, JSON.stringify([row.system, row.revision]), `/sources/${n}`, 'identity.duplicate-scope', report));
  const referenceEvidence = (rowId: string, list: string[], path: string) => list.forEach((id, n) => {
    if (entities.has(id)) derived.add(id, rowId);
    else if (!sources.has(id)) report(`${path}/${n}`, 'reference.unresolved', 'Unknown evidence or input.');
  });
  for (const collection of ['entities', 'relationships'] as const) {
    twin[collection].forEach((row, n) => {
      const path = `/${collection}/${n}/provenance`, p = row.provenance;
      if (!sources.has(p.source)) report(`${path}/source`, 'reference.unresolved', 'Unknown source.');
      unique(native, JSON.stringify([p.source, p.nativeId]), `${path}/nativeId`, 'identity.duplicate-native', report);
      referenceEvidence(row.id, p.derivedFrom ?? [], `${path}/derivedFrom`);
    });
  }
  const relations = new Set<string>();
  twin.relationships.forEach((row, n) => {
    const path = `/relationships/${n}`;
    unique(relations, JSON.stringify([row.type,row.source,row.target]), path, 'relationship.duplicate', report);
    for (const side of ['source','target'] as const) {
      if (!entities.has(row[side])) report(`${path}/${side}`, 'reference.unresolved', 'Unknown relationship endpoint.');
    }
    if (row.type === 'urn:open-orbit:relationship:contains' && entities.has(row.source) && entities.has(row.target)) contains.add(row.source,row.target);
  });
  const dependencies = new Set<string>();
  twin.entities.forEach((row, n) => {
    const path = `/entities/${n}`;
    const [module, references] = recordRules[row.kind];
    if (!Object.hasOwn(twin.modules, `ORBIT-MOD-${module}`)) report(`${path}/kind`, 'module.undeclared', `Declare ${module}.`);
    for (const [field, allowed] of Object.entries(references)) {
      const raw = row[field], values = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
      values.forEach((id, position) => {
        const target = entities.get(id as string), location = `${path}/${field}${Array.isArray(raw) ? `/${position}` : ''}`;
        if (!target) report(location, 'reference.unresolved', 'Unknown record.');
        else if (!allowed.includes(target.kind)) report(location, 'reference.kind', `Expected ${allowed.join(' or ')}.`);
      });
    }
    if (row.kind === 'state-assertion' && !entities.has(row.subject as string)) report(`${path}/subject`, 'reference.unresolved', 'Unknown assertion subject.');
    for (const field of ['evidence','inputs']) referenceEvidence(row.id, (row[field] as string[] | undefined) ?? [], `${path}/${field}`);
    checkWindows(row, path, report);
    if (row.kind === 'workspace') {
      const lower = row.lowerEastNorthMetres as number[], upper = row.upperEastNorthMetres as number[];
      if (lower.some((value, axis) => value >= upper[axis])) report(`${path}/upperEastNorthMetres`, 'spatial.extent', 'Workspace must have positive area.');
    }
    if (row.kind === 'observation' && instant(row.recordedAt) < instant(row.phenomenonTime)) report(`${path}/recordedAt`, 'time.observation', 'Observation was recorded before it occurred.');
    const prior = entities.get(row.supersedes as string);
    if (prior?.kind === row.kind) {
      const scope = row.kind === 'observation' ? ['target','property'] : ['subject','property','assertionKind'];
      if (scope.some(key => prior[key] !== row[key]) || instant(row.recordedAt) <= instant(prior.recordedAt)) {
        report(`${path}/supersedes`, 'revision.correction', 'Correction must keep scope and advance recorded time.');
      }
    }
    if (row.kind === 'decision') {
      const proposal = entities.get(row.proposal as string);
      if (proposal?.kind === 'proposal' && instant(row.decidedAt) < instant(proposal.createdAt)) report(`${path}/decidedAt`, 'time.decision', 'Decision predates its proposal.');
    }
    if (row.kind === 'authorization' && row.permission === 'allow') {
      const decision = entities.get(row.decision as string);
      if (decision?.kind === 'decision' && decision.outcome !== 'approved') report(`${path}/permission`, 'authorization.decision', 'Allow requires approval.');
    }
    if (row.kind === 'precedence') {
      const left = entities.get(row.predecessor as string), right = entities.get(row.successor as string);
      unique(dependencies, JSON.stringify([row.predecessor,row.successor,row.relation]), path, 'relationship.duplicate', report);
      if (left?.kind === 'activity' && right?.kind === 'activity') {
        if (left.schedule !== right.schedule) report(path, 'reference.schedule-scope', 'Activities must share a schedule.');
        else {
          precedence.add(left.id,right.id);
          const calendar = entities.get(row.calendar as string);
          if (calendar?.kind === 'calendar' && calendar.schedule !== left.schedule) report(`${path}/calendar`, 'reference.schedule-scope', 'Calendar must share the schedule.');
        }
      }
    }
  });
  for (const [graph, path] of [[precedence,'/entities'],[contains,'/relationships'],[derived,'/entities']] as const) {
    if (graph.hasCycle()) report(path, 'dependency.cycle', 'A directed graph contains a cycle.');
  }
  const extensions = new Set<string>();
  (twin.extensions ?? []).forEach((item,n) => {
    const path = `/extensions/${n}`;
    unique(extensions,item.namespace,`${path}/namespace`,'extension.duplicate',report);
    if (item.required) report(`${path}/required`,'extension.unsupported','Required extensions are unsupported.');
  });
  checkFinite(twin, report);
}
