type Row = Record<string, unknown>;

type DocumentLike = {
  get(): Promise<{ data: unknown }>;
  set(options: { data: Row }): Promise<void>;
};

type QueryLike = {
  doc(id: string): DocumentLike;
  where(condition: unknown): QueryLike;
  orderBy(field: string, direction: 'asc' | 'desc'): QueryLike;
  limit(count: number): QueryLike;
  skip(count: number): QueryLike;
  get(): Promise<{ data: unknown[] }>;
};

type QueryCommand = {
  kind: 'query';
  operation: 'eq' | 'gt' | 'lt' | 'in' | 'exists';
  value: unknown;
};

type LogicCommand = {
  kind: 'logic';
  operation: 'and' | 'or';
  expressions: unknown[];
};

type RegExpCommand = {
  kind: 'regexp';
  regexp: string;
  options: string;
};

type TransactionCollectionLike = {
  doc(id: string): DocumentLike;
};

type TransactionDatabaseLike = {
  collection(name: string): TransactionCollectionLike;
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

function documentNotFound(id: string): Error {
  return new Error(`document.get:fail document with _id ${id} does not exist`);
}

function conflict(): Error {
  return Object.assign(new Error('database transaction conflict'), {
    code: 'DATABASE_TRANSACTION_CONFLICT'
  });
}

function comparable(value: unknown): string | number {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number') return value;
  if (typeof value === 'string' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  throw new Error('Fake CloudBase 排序字段必须是原始值或日期');
}

function compare(left: unknown, right: unknown): number {
  const comparableLeft = comparable(left);
  const comparableRight = comparable(right);
  if (typeof comparableLeft === 'number' && typeof comparableRight === 'number') {
    return comparableLeft - comparableRight;
  }
  return String(comparableLeft).localeCompare(String(comparableRight));
}

function isQueryCommand(value: unknown): value is QueryCommand {
  if (!value || typeof value !== 'object') return false;
  const command = value as Partial<QueryCommand>;
  return (
    command.kind === 'query' &&
    (command.operation === 'eq' ||
      command.operation === 'gt' ||
      command.operation === 'lt' ||
      command.operation === 'in' ||
      command.operation === 'exists')
  );
}

function isRegExpCommand(value: unknown): value is RegExpCommand {
  if (!value || typeof value !== 'object') return false;
  const command = value as Partial<RegExpCommand>;
  return (
    command.kind === 'regexp' &&
    typeof command.regexp === 'string' &&
    typeof command.options === 'string'
  );
}

function textValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  return '';
}

function matchesField(actual: unknown, expected: unknown): boolean {
  if (isQueryCommand(expected)) {
    if (expected.operation === 'eq') return actual === expected.value;
    if (expected.operation === 'gt') return compare(actual, expected.value) > 0;
    if (expected.operation === 'lt') return compare(actual, expected.value) < 0;
    if (expected.operation === 'in') {
      return Array.isArray(expected.value) && expected.value.includes(actual);
    }
    return (actual !== undefined) === expected.value;
  }
  if (isRegExpCommand(expected)) {
    return new globalThis.RegExp(expected.regexp, expected.options).test(textValue(actual));
  }
  return actual === expected;
}

function matchesCondition(row: Row, condition: unknown): boolean {
  if (!condition || typeof condition !== 'object') return false;
  const logic = condition as Partial<LogicCommand>;
  if (logic.kind === 'logic') {
    const matches = (logic.expressions ?? []).map((expression) =>
      matchesCondition(row, expression)
    );
    return logic.operation === 'and' ? matches.every(Boolean) : matches.some(Boolean);
  }
  return Object.entries(condition as Row).every(([key, value]) => matchesField(row[key], value));
}

function queryCommand(operation: QueryCommand['operation'], value: unknown): QueryCommand {
  return { kind: 'query', operation, value };
}

class FakeQuery implements QueryLike {
  constructor(
    private readonly rows_: Row[],
    private readonly offset = 0,
    private readonly pageSize = 100,
    private readonly conditions: readonly unknown[] = [],
    private readonly ordering: readonly { field: string; direction: 'asc' | 'desc' }[] = []
  ) {}

  doc(id: string): DocumentLike {
    return documentFor(this.rows_, id);
  }

  where(condition: unknown): QueryLike {
    return new FakeQuery(
      this.rows_,
      this.offset,
      this.pageSize,
      [...this.conditions, condition],
      this.ordering
    );
  }

  orderBy(field: string, direction: 'asc' | 'desc'): QueryLike {
    return new FakeQuery(this.rows_, this.offset, this.pageSize, this.conditions, [
      ...this.ordering,
      { field, direction }
    ]);
  }

  limit(count: number): QueryLike {
    return new FakeQuery(this.rows_, this.offset, count, this.conditions, this.ordering);
  }

  skip(count: number): QueryLike {
    return new FakeQuery(this.rows_, count, this.pageSize, this.conditions, this.ordering);
  }

  get(): Promise<{ data: unknown[] }> {
    return Promise.resolve().then(() => {
      const matchingRows = this.rows_.filter((row) =>
        this.conditions.every((condition) => matchesCondition(row, condition))
      );
      matchingRows.sort((left, right) => {
        for (const { field, direction } of this.ordering) {
          const comparison = String(left[field]).localeCompare(String(right[field]));
          if (comparison !== 0) return direction === 'asc' ? comparison : -comparison;
        }
        return 0;
      });
      return { data: clone(matchingRows.slice(this.offset, this.offset + this.pageSize)) };
    });
  }
}

function documentFor(rows: Row[], id: string, beforeSet?: () => void): DocumentLike {
  return {
    get(): Promise<{ data: unknown }> {
      return Promise.resolve().then(() => {
        const row = rows.find((entry) => entry.id === id || entry._id === id);
        if (!row) throw documentNotFound(id);
        return { data: clone(row) };
      });
    },
    set({ data }: { data: Row }): Promise<void> {
      return Promise.resolve().then(() => {
        beforeSet?.();
        const next = { id, ...clone(data) };
        const index = rows.findIndex((entry) => entry.id === id || entry._id === id);
        if (index < 0) rows.push(next);
        else rows[index] = next;
      });
    }
  };
}

export class AtomicFakeDatabase {
  transactionRuns = 0;
  failWithConflictForRuns = 0;
  failWithConflictOnSetForRuns = 0;
  readonly retryBudgets: Array<number | undefined> = [];
  private revision = 0;

  readonly command = {
    eq: (value: unknown) => queryCommand('eq', value),
    gt: (value: unknown) => queryCommand('gt', value),
    lt: (value: unknown) => queryCommand('lt', value),
    in: (values: readonly unknown[]) => queryCommand('in', values),
    exists: (value: boolean) => queryCommand('exists', value),
    and: (...expressions: unknown[]): LogicCommand => ({
      kind: 'logic',
      operation: 'and',
      expressions
    }),
    or: (...expressions: unknown[]): LogicCommand => ({
      kind: 'logic',
      operation: 'or',
      expressions
    })
  };

  readonly RegExp = (options: { regexp: string; options?: string }): RegExpCommand => ({
    kind: 'regexp',
    regexp: options.regexp,
    options: options.options ?? ''
  });

  constructor(private collections: Record<string, Row[]> = {}) {}

  collection(name: string): QueryLike {
    return new FakeQuery((this.collections[name] ??= []));
  }

  rows(collection: string): Row[] {
    return clone(this.collections[collection] ?? []);
  }

  async runTransaction<T>(
    handler: (transaction: TransactionDatabaseLike) => Promise<T>,
    retry?: number
  ): Promise<T> {
    this.transactionRuns += 1;
    this.retryBudgets.push(retry);
    const startRevision = this.revision;
    const working = clone(this.collections);
    const transaction: TransactionDatabaseLike = {
      collection: (name) => ({
        doc: (id) =>
          documentFor((working[name] ??= []), id, () => {
            if (this.failWithConflictOnSetForRuns > 0) {
              this.failWithConflictOnSetForRuns -= 1;
              throw conflict();
            }
          })
      })
    };
    const result = await handler(transaction);
    if (this.failWithConflictForRuns > 0) {
      this.failWithConflictForRuns -= 1;
      throw conflict();
    }
    if (startRevision !== this.revision) throw conflict();
    this.collections = working;
    this.revision += 1;
    return result;
  }
}
