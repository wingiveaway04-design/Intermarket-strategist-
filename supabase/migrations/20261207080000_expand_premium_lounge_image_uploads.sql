-- Allow the Community bucket to accept all image MIME subtypes.
-- Keep the existing document/audio/video allow-list and the 20 MB per-file limit.
update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct mime_type order by mime_type)
  from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['image/*']::text[]) as mime_type
),
file_size_limit = 20971520
where id = 'premium-lounge';
