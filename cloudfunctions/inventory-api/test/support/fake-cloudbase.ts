type Row = Record<string, unknown>;

type DocumentLike = {
  get(): Promise<{ data: unknown }>;
  set(options: { data: Row }): Promise<void>;
};

type QueryLike = {
  doc(id: string): DocumentLike;
  where(condition: Row): QueryLike;
  orderBy(field: string, direction: 'asc' | 'desc'): QueryLike;
  limit(count: number): QueryLike;
  skip(count: number): QueryLike;
  get(): Promise<{ data: unknown[] }>;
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

class FakeQuery implements QueryLike {
  constructor(
    private readonly rows_: Row[],
    private readonly offset = 0,
    private readonly pageSize = 100,
    private readonly conditions: readonly Row[] = [],
    private readonly ordering: readonly { field: string; direction: 'asc' | 'desc' }[] = []
  ) {}

  doc(id: string): DocumentLike {
    return documentFor(this.rows_, id);
  }

  where(condition: Row): QueryLike {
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
        this.conditions.every((condition) =>
          Object.entries(condition).every(([key, value]) => row[key] === value)
        )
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
