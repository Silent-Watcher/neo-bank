# Enrollment Video Storage Operations

This guide covers the development-only Silo setup used by Enrollment video
verification (ADR-053). Storage administration is an operator task; the API
does not create Buckets, users, policies, CORS rules, or lifecycle rules.

The approved Silo image is pinned in `docker/compose.app.dev.yml` and uses a
named volume. Start the development stack with the documented Docker Compose
workflow. Silo is optional to API startup. Its S3 API and Console are bound to
host loopback on ports 9000 and 9001.

## Provision the private Bucket

Use the development Silo root identity only for the following one-time
administration. Configure a local `mc`/`mcli` alias with the root credentials
without putting those credentials in application configuration or shell
history. Create the private Bucket:

```sh
mc mb --region us-east-1 silo/neo-bank-enrollment-videos
```

Silo Buckets are private by default. Confirm there is no anonymous/public
policy. Do not grant the API identity `s3:ListBucket`, bucket administration,
or access to objects outside the two approved prefixes.

## API policy and credentials

Create an IAM policy named `neo-bank-enrollment-video-api` with exactly these
permissions, scoped to the named Bucket:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::neo-bank-enrollment-videos/staging/*"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject"],
      "Resource": ["arn:aws:s3:::neo-bank-enrollment-videos/videos/*"]
    }
  ]
}
```

For `mc`, save it as `video-policy.json` and create the policy with:

```sh
mc admin policy create silo neo-bank-enrollment-video-api ./video-policy.json
```

Create a dedicated non-human Silo user, attach only this policy, and create
one service account/access key for the API. Store the generated access key and
secret in `VIDEO_STORAGE_ACCESS_KEY_ID` and
`VIDEO_STORAGE_SECRET_ACCESS_KEY` in the API's private environment file. Do
not use root credentials or copy the service-account secret into this
repository. Verify the effective policy after creating the account.

Reconciliation uses a separate operator identity. Its policy may list only the
two prefixes, read final-object metadata, and delete staging objects. It must
not be the API identity and must not grant writes or deletes under `videos/`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": ["arn:aws:s3:::neo-bank-enrollment-videos"],
      "Condition": { "StringLike": { "s3:prefix": ["staging/*", "videos/*"] } }
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": ["arn:aws:s3:::neo-bank-enrollment-videos/videos/*"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::neo-bank-enrollment-videos/staging/*"]
    }
  ]
}
```

Keep its credentials in the ignored `apps/api/env/.env.video-reconcile` file,
under `VIDEO_RECONCILIATION_ACCESS_KEY_ID` and
`VIDEO_RECONCILIATION_SECRET_ACCESS_KEY`. Its endpoint defaults to
`http://localhost:9000`. The CLI also reads the development `DATABASE_URL`.

## Bucket CORS

Configure the Bucket CORS document below. It permits browser POSTs only from
the approved development web origin; S3 CORS does not grant object access by
itself. The signed POST policy and IAM identity still enforce the write
boundary.

```xml
<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <CORSRule>
    <AllowedOrigin>http://localhost:3000</AllowedOrigin>
    <AllowedMethod>POST</AllowedMethod>
    <AllowedHeader>Content-Type</AllowedHeader>
    <MaxAgeSeconds>3600</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>
```

Save as `video-cors.xml` and apply/read it back:

```sh
mc cors set silo/neo-bank-enrollment-videos ./video-cors.xml
mc cors get silo/neo-bank-enrollment-videos
```

Do not add wildcard origins, credential support, exposed response headers, or
production origins. API CORS is configured independently.

## Staging cleanup lifecycle

Add a seven-day expiration rule scoped to staging objects only:

```sh
mc ilm rule add --prefix staging/ --expire-days 7 silo/neo-bank-enrollment-videos
mc ilm rule ls silo/neo-bank-enrollment-videos
```

There is no lifecycle expiration for `videos/`. The rule is a backstop for
abandoned uploads and failed bounded delete attempts; it is not a substitute
for database reconciliation.

Do not roll back `Migration20261202002610` after Challenges or Intents exist
without an explicit history-retention decision. Its `down()` drops both tables;
final objects and `Enrollment.videoKey` values remain, losing their Intent
records and reconciliation links.

## Verification gates

Before relying on this setup, verify the pinned Silo release in the
development environment: Presigned POST policy enforcement, S3 `LastModified`
precision, conditional copy behavior, metadata replacement and readback,
destination verification, CORS preflight, and timeout/error behavior. The API
uses the measured timestamp precision to choose its expiry safety margin. Do
not infer Silo compatibility from AWS SDK mocks. The pinned image currently
cannot be pulled in this environment (Docker Hub returned HTTP 403), so these
runtime checks remain outstanding. Keep unverified storage behavior gated.

Run the reconciliation command without arguments to inspect storage and emit
JSON-lines in dry-run mode. It preserves staging objects with `PENDING` or
`PROCESSING` Intents, proposes deletion only for staging objects associated
with terminal or missing Intents, and checks final-object Intent markers. It
never deletes final objects; unmatched or unmarked final objects are reported
for manual review. If destination verification fails after copy, the API leaves
the final object for manual review because its normal identity cannot delete
from `videos/`. An operator may disposition it only through a separately
approved, audited procedure with temporary manual permissions: confirm the
Intent marker and database record, confirm no Enrollment references the key,
record the key and reason, then delete only that exact object and record the
result. Never grant final-object deletion to the API or reconciliation
identity. Apply staging cleanup only after reviewing the dry-run:

```sh
pnpm --filter @neo-bank/api video-storage:reconcile
pnpm --filter @neo-bank/api video-storage:reconcile -- --apply
```

Both database access and the operator Silo identity are required. The command
closes Silo and database clients when it exits. Its production readiness and
behavior against Silo still require the release verification below.

Silo is development-only. Review its AGPL-3.0-or-later license and production
security/operations separately before considering production use.

## References

- [Silo Bucket CORS](https://silo.pigsty.io/reference/minio-mc/mc-cors/)
- [Silo lifecycle rules](https://silo.pigsty.io/reference/minio-mc/mc-ilm-rule-add/)
- [Silo policy-based access control](https://silo.pigsty.io/administration/identity-access-management/policy-based-access-control/)
- [Silo service accounts](https://silo.pigsty.io/reference/minio-mc-admin/mc-admin-user-svcacct/)
- [Silo access keys](https://silo.pigsty.io/reference/minio-mc-admin/mc-admin-accesskey-create/)
