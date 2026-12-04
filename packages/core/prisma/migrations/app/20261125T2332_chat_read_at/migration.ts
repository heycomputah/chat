#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/a7529d2ec5d150ccafa6d9fdbecf8b8e607925e41c0d89f2cf223770a6146664/contract';
import startContract from '../../snapshots/a7529d2ec5d150ccafa6d9fdbecf8b8e607925e41c0d89f2cf223770a6146664/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9d5a91de913ee9e71f219fe30ff0c206e6c1a96ffb3ec1ccf4ebfd20ef1af926/contract';
import endContract from '../../snapshots/9d5a91de913ee9e71f219fe30ff0c206e6c1a96ffb3ec1ccf4ebfd20ef1af926/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'chat',
        column: col('readAt', 'timestamp(3)', {
          notNull: true,
          default: fn(sql`now()`),
          codecRef: { codecId: 'pg/timestamp-temporal@1', typeParams: { precision: 3 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
