-- Seed the initial AI Economy Intelligence source registry.
-- These are source records only; no collectors are enabled by this migration.
insert into public.ai_economy_sources (source_key, name, category, base_url, trust_level, is_active)
values
  ('sec-edgar', 'U.S. Securities and Exchange Commission — EDGAR', 'official', 'https://www.sec.gov/edgar/search/', 'primary', true),
  ('microsoft-ir', 'Microsoft Investor Relations', 'official', 'https://www.microsoft.com/en-us/investor/', 'primary', true),
  ('alphabet-ir', 'Alphabet Investor Relations', 'official', 'https://abc.xyz/investor/', 'primary', true),
  ('amazon-ir', 'Amazon Investor Relations', 'official', 'https://ir.aboutamazon.com/', 'primary', true),
  ('meta-ir', 'Meta Investor Relations', 'official', 'https://investor.atmeta.com/', 'primary', true),
  ('nvidia-ir', 'NVIDIA Investor Relations', 'official', 'https://investor.nvidia.com/', 'primary', true),
  ('eia', 'U.S. Energy Information Administration', 'official', 'https://www.eia.gov/', 'primary', true),
  ('iea', 'International Energy Agency', 'official', 'https://www.iea.org/', 'primary', true),
  ('fred', 'Federal Reserve Economic Data (FRED)', 'official', 'https://fred.stlouisfed.org/', 'primary', true),
  ('federal-reserve', 'Board of Governors of the Federal Reserve System', 'official', 'https://www.federalreserve.gov/', 'primary', true),
  ('cftc-cot', 'U.S. CFTC — Commitments of Traders', 'official', 'https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm', 'primary', true),
  ('bls', 'U.S. Bureau of Labor Statistics', 'official', 'https://www.bls.gov/', 'primary', true),
  ('bea', 'U.S. Bureau of Economic Analysis', 'official', 'https://www.bea.gov/', 'primary', true),
  ('farside-btc-etf-flows', 'Farside Investors — Bitcoin ETF Flows', 'market_data', 'https://farside.co.uk/BTC/', 'secondary', true),
  ('ishares-ibit', 'iShares Bitcoin Trust ETF (IBIT)', 'official', 'https://www.ishares.com/us/products/333011/ishares-bitcoin-trust-etf', 'primary', true),
  ('fidelity-fbtc', 'Fidelity Wise Origin Bitcoin Fund (FBTC)', 'official', 'https://www.fidelity.com/etfs/fbtc', 'primary', true),
  ('grayscale-gbtc', 'Grayscale Bitcoin Trust ETF (GBTC)', 'official', 'https://etfs.grayscale.com/gbtc', 'primary', true)
on conflict (source_key) do update set
  name = excluded.name,
  category = excluded.category,
  base_url = excluded.base_url,
  trust_level = excluded.trust_level,
  updated_at = now();
