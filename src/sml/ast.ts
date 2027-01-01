export const SML_LIMITS = {
  MAX_SOURCE_LENGTH: 16000,
  MAX_AST_DEPTH: 10,
  MAX_NODES: 160,
  MAX_ARGS_PER_CALL: 20,
  MAX_ARRAY_ITEMS: 50,
  MAX_STRING_LENGTH: 2000,
} as const;

export const SML_ALLOWED_INTERNAL_ROUTES = [
  '/',
  '/discover',
  '/courses',
  '/community',
  '/swaps',
  '/messages',
  '/wallet',
  '/profile',
  '/admin',
  '/approvals',
] as const;

export type SmlAllowedInternalRoute = (typeof SML_ALLOWED_INTERNAL_ROUTES)[number];

export interface SmlSpan {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
}

export type SmlPrimitive = string | number | boolean | null;
export type SmlValue = SmlPrimitive | SmlValue[] | { [key: string]: SmlValue };

export interface SmlArg {
  name: string | null;
  value: SmlValue;
  span: SmlSpan;
}

export interface SmlCallNode {
  type: 'Call';
  name: string;
  args: SmlArg[];
  children: SmlCallNode[];
  span: SmlSpan;
}

export interface SmlProgram {
  type: 'Program';
  body: SmlCallNode[];
  nodeCount: number;
  maxDepth: number;
}

export type SmlDiagnosticSeverity = 'error' | 'warning' | 'info';

export interface SmlDiagnostic {
  severity: SmlDiagnosticSeverity;
  code: string;
  message: string;
  line: number;
  col: number;
  functionName?: string;
}

export type SmlImplementationStatus =
  | 'implemented'
  | 'planned'
  | 'integration-dependent';

export type SmlCategory =
  | 'Core'
  | 'Text'
  | 'Layout'
  | 'Style'
  | 'Components'
  | 'SkillSwap'
  | 'Media'
  | 'Motion'
  | 'Interaction'
  | 'Data'
  | 'Utilities';

export type SmlParamKind = 'string' | 'number' | 'boolean' | 'color' | 'url' | 'list' | 'object' | 'any';

export interface SmlParamSpec {
  name: string;
  positionalIndex?: number;
  kind: SmlParamKind;
  required?: boolean;
  description: string;
}

export interface SmlFunctionSpec {
  id: string;
  name: string;
  module: string;
  category: SmlCategory;
  suffix: string;
  purpose: string;
  usage: string;
  status: SmlImplementationStatus;
  supportsChildren: boolean;
  requiresSignedIn?: boolean;
  requiresAdmin?: boolean;
  params: SmlParamSpec[];
}

export interface SmlParseResult {
  program: SmlProgram | null;
  diagnostics: SmlDiagnostic[];
}

export interface SmlValidationResult {
  ok: boolean;
  program: SmlProgram | null;
  diagnostics: SmlDiagnostic[];
  errors: SmlDiagnostic[];
  warnings: SmlDiagnostic[];
}
