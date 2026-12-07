select cron.unschedule('ais-earnings-intelligence-sync');

select cron.schedule(
  'ais-earnings-intelligence-sync',
  '15 */6 * * *',
  $$
    select net.http_post(
      url := 'https://bqyciqssjixztynhiiwh.supabase.co/functions/v1/earnings-ingestion',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-ais-cron-token', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'ais_earnings_cron_token'
          limit 1
        )
      ),
      body := jsonb_build_object('trigger', 'scheduled', 'requested_at', now()),
      timeout_milliseconds := 30000
    );
  $$
);