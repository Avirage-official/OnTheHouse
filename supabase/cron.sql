-- OnTheHouse scheduled cleanup. Run this AFTER schema.sql, as its own query.
-- Every 15 minutes it expires unused codes and closes accounts that missed the deadline.
-- If it errors, turn on pg_cron first: Database -> Extensions -> pg_cron, then run it again.

create extension if not exists pg_cron;
select cron.schedule('onthehouse-expire-overdue', '*/15 * * * *', $$select public.expire_overdue()$$);

-- Added with 005_gigs.sql: close applications that nobody answered (no penalty).
select cron.schedule('onthehouse-expire-applications', '*/15 * * * *', $$select public.expire_applications()$$);
