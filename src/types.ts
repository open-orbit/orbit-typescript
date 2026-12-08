export interface Diagnostic {
  code: string;
  pointer: string;
  message: string;
}

export interface Identified {
  id: string;
  [key: string]: unknown;
}

export interface Provenance {
  source: string;
  nativeId: string;
  derivedFrom?: string[];
}

export interface Entity extends Identified {
  kind: string;
  provenance: Provenance;
}

export interface Source extends Identified {
  system: string;
  revision: string;
  uri: string;
}

export interface Relationship extends Identified {
  type: string;
  source: string;
  target: string;
  provenance: Provenance;
}

export interface Twin {
  format: 'ORBIT-COMPOSED-TWIN';
  specificationVersion: '0.2.0-draft.1';
  twinId: string;
  revision: string;
  previousRevision?: string;
  modules: Record<string, '0.2.0-draft.1'>;
  sources: Source[];
  entities: Entity[];
  relationships: Relationship[];
  extensions?: {namespace: string; version: string; required: boolean; payload: Record<string, unknown>}[];
}

export interface StageItem extends Identified {
  source: string;
  nativeId: string;
}

export interface Edge {
  predecessor: string;
  successor: string;
  type: string;
  elapsedLagMinutes: number;
}

export interface Staging {
  profile: 'ORBIT-PROFILE-STAGING';
  version: '0.1.0';
  sources: (Identified & {kind: string})[];
  assets: StageItem[];
  activities: StageItem[];
  stagingLinks: {asset: string; activity: string}[];
  precedence: Edge[];
}

export type OrbitData = Twin | Staging;
export type Report = (pointer: string, code: string, message: string) => void;
