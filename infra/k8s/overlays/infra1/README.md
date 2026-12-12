# TimeLines on infra1

The infra1 overlay deploys TimeLines behind the cluster's Authentik outpost.
Cloudforge owns the namespace, encrypted Secrets, Authentik blueprint and Flux
source. The Flux Kustomization is initially suspended. The application images
are pinned to ARM64 images published from commit
`16abbbcf0b694a92815ee86e245687a60b25ef4c`.

## Prerequisites and rollout

1. For future updates, publish the backend, frontend and event-processor ARM64
   images with the `Infra1 images` workflow. It tags all three images
   `infra1-<commit-sha>`. Update the image references in the base manifests to
   the same successfully published commit and its registry digests.
2. Verify that `timelines-ghcr` can pull those images. Cloudforge's infra1
   platform creates it and the encrypted `timelines-mongodb` and
   `timelines-ingestion` Secrets. The pull credential is re-encrypted for
   infra1 and currently shares the existing cloudforge registry credential;
   rotate it to a separate read-only credential when available.
3. Ensure Flux platform, cert-manager issuers, Longhorn's backup target, and
   the managed Authentik outpost are healthy. Apply the infra1 blueprint and
   verify the TimeLines provider appears in the outpost. Existing Authentik
   deployments may require a blueprint reimport.
4. Configure the remote-managed Cloudflare Tunnel hostname
   `timelines.loitzl.com` to route to infra1's ingress-nginx, then enable the
   cloudforge Flux Kustomization only after the images and Secrets exist.
   The tunnel provides HTTPS to the client; the existing infra1 ingress
   convention uses HTTP inside the trusted cluster network.
5. Check the Flux Kustomization, the MongoDB init Job and StatefulSet, PVCs,
   backend, processor, frontend, certificate, and ingress. Verify anonymous
   `/` and `/graphql` requests and WebSocket upgrades cannot reach the app;
   validate Authentik login, GraphQL HTTP and WebSocket subscriptions, and
   the bearer-token-only `/ingest` route. Ingress isolation is essential:
   the backend itself does not authenticate GraphQL.
   Also send an unauthenticated raw `POST /graphql/../ingest` (for example,
   using `curl --path-as-is`) and confirm it cannot execute a GraphQL operation,
   whether the proxy forwards or normalizes the path.

No Home Assistant changes, historical data migration or old deployment
cleanup are part of this rollout.

## MongoDB and backups

The Pi 4-compatible MongoDB 4.4.18 image is pinned to a tested ARM64 digest.
MongoDB 4.4 is end-of-life and no longer receives upstream security fixes;
restrict database access with the included network policy and plan a move to
supported hardware and software. Official 4.4.19 and newer tested builds
exited with illegal instructions on infra1's Cortex-A72 CPUs.

MongoDB is a single `rs0` member on a three-replica Longhorn volume. Volume
replication is not database quorum or zero-downtime failover. The replica-init
Job is idempotent and uses stable pod DNS; the keyfile and database credentials
are persisted in an infra1 SOPS Secret. Do not rotate the keyfile or database
credentials without coordinating the running database and its backups.

At 01:00 cluster-controller time, `timelines-mongodb-dump` writes a compressed
`mongodump --oplog` archive to `timelines-mongodb-dumps`, rotating by weekday.
Longhorn's default group backs up both PVCs daily at 02:00. Monitor both the
CronJob and Longhorn backup success: a failed or long-running dump can leave
the previous archive in place. The dump PVC is initially 8 GiB; increase it
before seven archives approach its capacity. Archives contain database data
and password hashes and must be treated as sensitive.

To verify recovery, restore the dump PVC's Longhorn backup to a **separate**
volume, attach it read-only to an isolated MongoDB 4.4.18 restore pod, and
restore an archive into a fresh isolated replica set:

```bash
mongorestore --gzip --archive=/backup/day-<weekday>.archive.gz --oplogReplay
```

Verify a known record and application queries before relying on the backup.
The same approach was exercised on an isolated infra1 test volume; an
application-consistent snapshot was also restored and its marker verified.
Restore targets must not use the production MongoDB service or public ingress.
The event processor has no durable change-stream resume token and may miss
events while stopped; restarting it does not replay those events.

## Rollback

Remove or disable the new Cloudflare route first, suspend the TimeLines Flux
Kustomization, and preserve the PVCs and backups. Removing the namespace or
claims can delete their Longhorn volumes because the StorageClass reclaim
policy is `Delete`. Remove the TimeLines Authentik provider separately without
changing the existing Longhorn provider. Do not alter the previous deployment
or Home Assistant.
