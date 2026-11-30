import { Migration } from '@mikro-orm/migrations';

export class Migration20261201023443 extends Migration {
  override name = 'Migration20261201023443';

  override up(): void | Promise<void> {
    // Drop the old username format CHECK constraint (allows dots/hyphens, no double underscore check)
    this.addSql(`alter table "enrollments" drop constraint "enrollments_username_format";`);

    // Add the new username format CHECK (ASCII alphanumeric + underscore only, 3-30 chars)
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_username_format" check (username ~ '^[a-z0-9_]{3,30}$');`,
    );

    // Add CHECK for no consecutive underscores
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_username_no_double_underscore" check (username !~ '__');`,
    );
  }

  override down(): void | Promise<void> {
    // Drop the new constraints
    this.addSql(`alter table "enrollments" drop constraint "enrollments_username_format";`);
    this.addSql(
      `alter table "enrollments" drop constraint "enrollments_username_no_double_underscore";`,
    );

    // Restore the old username format CHECK (allows dots/hyphens, no double underscore check)
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_username_format" check (username ~ '^[a-z0-9._-]{3,30}$');`,
    );
  }
}
