import { Migration } from '@mikro-orm/migrations';

// The 22 approved catalog entries (ADR-052), in approved order. This seed is
// the catalog's single source of truth: the application reads it from the
// database and keeps no copy in code. Several titles and one category contain
// a zero-width non-joiner (U+200C, written as an escape so the exact bytes are
// visible). The values are authoritative and are never normalized.
const OCCUPATIONS: ReadonlyArray<readonly [title: string, category: string]> = [
  ['کارمند بخش دولتی', 'مشاغل کارمندی و دولتی'],
  ['کارمند بخش خصوصی', 'مشاغل کارمندی و دولتی'],
  ['معلم / فرهنگی / استاد دانشگاه', 'مشاغل کارمندی و دولتی'],
  ['نیروهای مسلح / نظامی', 'مشاغل کارمندی و دولتی'],
  ['بازنشسته', 'مشاغل کارمندی و دولتی'],
  ['شغل آزاد / خویش\u200cفرما', 'مشاغل آزاد، تخصصی و فنی'],
  ['کاسب / مغازه\u200cدار / بازرگان', 'مشاغل آزاد، تخصصی و فنی'],
  ['برنامه\u200cنویس / متخصص فناوری اطلاعات (IT)', 'مشاغل آزاد، تخصصی و فنی'],
  ['مهندس', 'مشاغل آزاد، تخصصی و فنی'],
  ['پزشک / پرستار / کادر درمان', 'مشاغل آزاد، تخصصی و فنی'],
  ['وکیل / مشاور حقوقی', 'مشاغل آزاد، تخصصی و فنی'],
  ['طراح / هنرمند / فعال رسانه\u200cای', 'مشاغل آزاد، تخصصی و فنی'],
  ['بازاریاب / فروشنده', 'مشاغل آزاد، تخصصی و فنی'],
  ['راننده (تاکسی، اینترنتی، حمل\u200cونقل)', 'مشاغل آزاد، تخصصی و فنی'],
  ['کارگر (ساده یا ماهر)', 'مشاغل آزاد، تخصصی و فنی'],
  ['کشاورز / دامدار', 'مشاغل آزاد، تخصصی و فنی'],
  ['دانشجو', 'سایر وضعیت\u200cها'],
  ['دانش\u200cآموز', 'سایر وضعیت\u200cها'],
  ['خانه\u200cدار', 'سایر وضعیت\u200cها'],
  ['روحانی', 'سایر وضعیت\u200cها'],
  ['فاقد شغل / بیکار', 'سایر وضعیت\u200cها'],
  ['سایر', 'سایر وضعیت\u200cها'],
];

export class Migration20261201041249 extends Migration {
  override name = 'Migration20261201041249';

  override up(): void | Promise<void> {
    // Catalog table: the inherited BaseEntity columns (ADR-029) plus the two
    // business columns. `title` is the public contract, so it is unique.
    this.addSql(
      `create table "occupations" ("id" bigserial primary key, "created_at" timestamptz(3) not null, "updated_at" timestamptz(3) null, "created_by" bigint null, "updated_by" bigint null, "version" int not null default 1, "deleted_at" timestamptz(3) null, "title" text not null, "category" text not null);`,
    );
    this.addSql(
      `alter table "occupations" add constraint "base_entity_id_positive" check (id > 0);`,
    );
    this.addSql(
      `alter table "occupations" add constraint "occupations_title_unique" unique ("title");`,
    );

    // Seed. `created_at` carries no database default (the ORM owns it), so
    // these raw inserts supply it. The values are compile-time constants from
    // OCCUPATIONS above — never client input — so embedding them is safe.
    // Use a single fixed timestamp for all rows (one clock reading, ADR-041).
    const seedTime = new Date().toISOString();
    const rows = OCCUPATIONS.map(
      ([title, category]) =>
        `('${seedTime}', '${title.replace(/'/g, "''")}', '${category.replace(/'/g, "''")}')`,
    ).join(', ');
    this.addSql(`insert into "occupations" ("created_at", "title", "category") values ${rows}`);

    // Enrollment → catalog relationship. Nullable: an incomplete enrollment
    // has no occupation yet. RESTRICT: a catalog row referenced by an
    // enrollment cannot be deleted (catalog lifecycle management is deferred).
    this.addSql(`alter table "enrollments" add "occupation_id" bigint null;`);
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_occupation_id_foreign" foreign key ("occupation_id") references "occupations" ("id") on delete restrict;`,
    );

    // Index on FK source column for join/filter performance (CR-05).
    this.addSql(`create index "enrollments_occupation_id_idx" on "enrollments" ("occupation_id");`);

    // Backfill the foreign key from the legacy free-text column by exact
    // title match only. Unmatched rows keep their text and a NULL foreign
    // key — nothing is dropped or rewritten.
    this.addSql(
      `update "enrollments" set "occupation_id" = "occupations"."id" from "occupations" where "enrollments"."occupation" = "occupations"."title" and "enrollments"."occupation_id" is null;`,
    );
  }

  override down(): void | Promise<void> {
    // Exact reverse. The legacy `occupation` text column was never touched,
    // so there is nothing to restore; rows created after this migration lose
    // their occupation reference, as the down() of any new column does.
    this.addSql(
      `alter table "enrollments" drop constraint if exists "enrollments_occupation_id_foreign";`,
    );
    this.addSql(`alter table "enrollments" drop index if exists "enrollments_occupation_id_idx";`);
    this.addSql(`alter table "enrollments" drop column if exists "occupation_id";`);
    this.addSql(`drop table if exists "occupations";`);
  }
}
