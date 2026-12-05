-- Point the Bitcoin ETF flow registry entry at the exact all-data page used by the collector.
update public.ai_economy_sources
set base_url = 'https://farside.co.uk/bitcoin-etf-flow-all-data/',
    updated_at = now()
where source_key = 'farside-btc-etf-flows';
