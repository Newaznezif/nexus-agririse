# Supabase project recovery assessment

Investigation date 20 December 2026. No project state, production settings,
data, credentials, migrations or PRs were changed.

## Findings

| Question | Classification | Evidence |
| --- | --- | --- |
| Identity | Confirmed | The Supabase connector lists Nexusagririse in the Hackathon organization, eu-west-1. The public production login bundle and the repository's documented project reference matched this project in the preceding verification. |
| Status | Confirmed | The connector reports INACTIVE. The authenticated project dashboard explicitly says the project is paused and offers Resume project. |
| Recovery eligibility | Confirmed as offered | The dashboard says this project can be resumed until 16 December 2027. Successful resumption has not been tested. |
| Cause | Unverified | The organization is on the Free plan. Inactivity pausing is possible, as are a manual pause or billing-related restrictions. No project-specific reason was displayed. |
| Permission | Confirmed for dashboard role | The signed-in account is listed as Owner in organization Team. Supabase documents project restore permission for owners and administrators. The Resume action was not executed. |
| Database health | Blocked by missing access | Database calls previously timed out while the project was paused. The project health advisor returned no lints, which does not establish database availability. |
| Platform incident | Unverified for the project | The public status page reported all systems operational during inspection. This does not rule out a project-specific problem. |

## Integration

The production Vercel alias remains READY at main commit 4cb0524.
The application expects NEXT_PUBLIC_SUPABASE_URL and
NEXT_PUBLIC_SUPABASE_ANON_KEY for user authentication, and
SUPABASE_SERVICE_ROLE_KEY for trusted server-side data operations.
SYNC_SECRET authorizes sync. No variable values were displayed or changed.

The local repository has no supabase/config.toml or local environment file
other than .env.example. The tracked documentation contains one distinct
Supabase project host reference, matching the administrative project.
Recent changes to lib/serverSupabase.ts scope the caller's token to a request.
They do not pause projects or alter the Supabase project reference.
The actual runtime service-role configuration remains unverified.

## Recovery and preservation

The authenticated dashboard offers Resume project and Download backups.
Supabase documents a one-year dashboard restore window from pausing.
Resuming a paused project is documented to preserve its data and configuration.
The dashboard states that backups and storage objects remain safe. Database
backups alone do not contain Storage object bytes, so independently verify
storage availability and any separate backups after an authorized recovery.
No restore or backup download was performed here.

If the project is outside its restore window, Supabase documents backup and
Storage downloads for migration before deletion. Deletion is irreversible.
This project currently shows an in-window resume option. If that option
fails or the dashboard reports billing restrictions, contact Supabase Support
and review the organization's Billing page with the owner. Do not assume
a replacement project is necessary.

## Exact next action

An authorized owner or administrator should open the existing Nexusagririse
project in the Hackathon dashboard and review its paused notice, deadline and
any billing warnings. If resumption is separately authorized, select
Resume project and confirm. This investigation intentionally stopped before
that action. After recovery, verify database connectivity, Auth and Storage,
then run the read-only security and migration checks documented in
PRODUCTION_DATABASE_SECURITY_VERIFICATION.md. Escalate a failed resume to
Supabase Support using the project dashboard.

## Official sources

- [Project dashboard](https://supabase.com/dashboard/project/qaidhpvxdmrsjvdcavns)
- [Project pausing and restoration](https://supabase.com/docs/guides/platform/free-project-pausing)
- [Access control](https://supabase.com/docs/guides/platform/access-control)
- [Billing FAQ](https://supabase.com/docs/guides/platform/billing-faq)
- [Database backups](https://supabase.com/docs/guides/platform/backups)
- [Recovery after one year](https://supabase.com/kb/troubleshooting/restore-project-after-90-days-pause)
- [Platform status](https://status.supabase.com/)
