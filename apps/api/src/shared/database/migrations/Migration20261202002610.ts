import { Migration } from '@mikro-orm/migrations';

export class Migration20261202002610 extends Migration {
  override name = 'Migration20261202002610';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "enrollment_video_challenges" ("id" bigserial primary key, "created_at" timestamptz(3) not null, "updated_at" timestamptz(3) null, "created_by" bigint null, "updated_by" bigint null, "version" int not null default 1, "deleted_at" timestamptz(3) null, "public_id" uuid not null default uuidv7(), "enrollment_id" bigint not null, "code" varchar(4) not null, "status" varchar(16) not null default 'ISSUED', "expires_at" timestamptz(3) not null, "consumed_at" timestamptz(3) null);`,
    );
    this.addSql(
      `alter table "enrollment_video_challenges" add constraint "base_entity_id_positive" check (id > 0), add constraint "enrollment_video_challenges_code_format" check (code ~ '^[0-9]{4}$'), add constraint "enrollment_video_challenges_status_valid" check (status in ('ISSUED', 'CONSUMED', 'EXPIRED')), add constraint "enrollment_video_challenges_expiration_after_creation" check (expires_at > created_at), add constraint "enrollment_video_challenges_consumed_at_matches_status" check (((status = 'CONSUMED') AND consumed_at IS NOT NULL) OR ((status <> 'CONSUMED') AND consumed_at IS NULL)), add constraint "enrollment_video_challenges_public_id_unique" unique ("public_id"), add constraint "enrollment_video_challenges_enrollment_id_foreign" foreign key ("enrollment_id") references "enrollments" ("id") on delete restrict;`,
    );
    this.addSql(
      `create unique index "enrollment_video_challenges_one_issued_per_enrollment" on "enrollment_video_challenges" ("enrollment_id") where status = 'ISSUED';`,
    );
    this.addSql(
      `create index "enrollment_video_challenges_enrollment_created_at_index" on "enrollment_video_challenges" ("enrollment_id", "created_at");`,
    );

    this.addSql(
      `create table "enrollment_video_upload_intents" ("id" bigserial primary key, "created_at" timestamptz(3) not null, "updated_at" timestamptz(3) null, "created_by" bigint null, "updated_by" bigint null, "version" int not null default 1, "deleted_at" timestamptz(3) null, "public_id" uuid not null default uuidv7(), "challenge_id" bigint not null, "staging_object_key" text not null, "final_object_key" text not null, "declared_content_type" varchar(64) not null, "declared_size_bytes" bigint not null, "status" varchar(16) not null default 'PENDING', "expires_at" timestamptz(3) not null, "processing_lease_token" uuid null, "processing_lease_expires_at" timestamptz(3) null, "source_etag" text null, "verified_at" timestamptz(3) null);`,
    );
    this.addSql(
      `alter table "enrollment_video_upload_intents" add constraint "base_entity_id_positive" check (id > 0), add constraint "enrollment_video_upload_intents_content_type_valid" check (declared_content_type in ('video/webm', 'video/mp4')), add constraint "enrollment_video_upload_intents_size_valid" check (declared_size_bytes > 0 AND declared_size_bytes <= 20971520), add constraint "enrollment_video_upload_intents_status_valid" check (status in ('PENDING', 'PROCESSING', 'VERIFIED', 'EXPIRED', 'FAILED')), add constraint "enrollment_video_upload_intents_staging_key_prefix" check (staging_object_key LIKE 'staging/%'), add constraint "enrollment_video_upload_intents_final_key_prefix" check (final_object_key LIKE 'videos/%'), add constraint "enrollment_video_upload_intents_lease_fields_paired" check ((processing_lease_token IS NULL) = (processing_lease_expires_at IS NULL)), add constraint "enrollment_video_upload_intents_processing_requires_lease" check (status <> 'PROCESSING' OR processing_lease_token IS NOT NULL), add constraint "enrollment_video_upload_intents_verified_requires_timestamp" check (status <> 'VERIFIED' OR verified_at IS NOT NULL), add constraint "enrollment_video_upload_intents_public_id_unique" unique ("public_id"), add constraint "enrollment_video_upload_intents_challenge_id_unique" unique ("challenge_id"), add constraint "enrollment_video_upload_intents_challenge_id_foreign" foreign key ("challenge_id") references "enrollment_video_challenges" ("id") on delete restrict;`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "enrollment_video_upload_intents";`);
    this.addSql(`drop table if exists "enrollment_video_challenges";`);
  }
}
