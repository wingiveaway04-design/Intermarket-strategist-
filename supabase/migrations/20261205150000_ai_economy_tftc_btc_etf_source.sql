-- Add TFTC's openly licensed Bitcoin ETF flow dataset as a distinct source.
-- Preserve the Farside registry record for provenance; disable its blocked collector source.
insert into public.ai_economy_sources (source_key, name, category, base_url, trust_level, is_active)
values (
  'tftc-btc-etf-flows',
  'The Commoner Bitcoin ETF Tracker by TFTC',
  'market_data',
  'https://www.tftc.io/bitcoin-etf-flows/data.json',
  'secondary',
  true
)
on conflict (source_key) do update set
  name = excluded.name,
  category = excluded.category,
  base_url = excluded.base_url,
  trust_level = excluded.trust_level,
  is_active = true,
  updated_at = now();

update public.ai_economy_sources
set is_active = false,
    updated_at = now()
where source_key = 'farside-btc-etf-flows';
