import { Entity, Property } from '@mikro-orm/decorators/legacy';

import { BaseEntity } from '#database/base.entity.js';

/**
 * Occupation catalog entry (ADR-052): one of the 22 approved titles the
 * client may submit, grouped by category. Seeded by
 * `Migration20261201041249` — the database is the catalog's single source of
 * truth and the application keeps no copy in code. Only `title` and
 * `category` are ever exposed; the id stays internal.
 */
@Entity({ tableName: 'occupations' })
export class Occupation extends BaseEntity {
  /** Exact public title (several contain ZWNJ — never normalized). Unique. */
  @Property({ columnType: 'text', unique: true })
  title!: string;

  /** Display grouping (e.g. «مشاغل کارمندی و دولتی»). */
  @Property({ columnType: 'text' })
  category!: string;
}
