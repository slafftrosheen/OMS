-- Original CorelDRAW sources share the converter's 30 MiB limit.
BEGIN;
ALTER TABLE public.toolkit_assets DROP CONSTRAINT IF EXISTS toolkit_assets_mime_type_check;
ALTER TABLE public.toolkit_assets ADD CONSTRAINT toolkit_assets_mime_type_check CHECK (
  mime_type IN ('image/png','image/jpeg','image/webp','image/gif','application/pdf','video/mp4',
    'video/webm','audio/mpeg','audio/wav','audio/ogg','audio/mp4','application/vnd.corel-draw')
);
ALTER TABLE public.toolkit_assets DROP CONSTRAINT IF EXISTS toolkit_assets_bytes_check;
ALTER TABLE public.toolkit_assets ADD CONSTRAINT toolkit_assets_bytes_check CHECK (
  bytes > 0 AND bytes <= CASE WHEN mime_type='application/vnd.corel-draw' THEN 31457280 ELSE 26214400 END
);
UPDATE storage.buckets
SET allowed_mime_types = CASE
  WHEN allowed_mime_types IS NULL OR 'application/vnd.corel-draw'=ANY(allowed_mime_types) THEN allowed_mime_types
  ELSE array_append(allowed_mime_types,'application/vnd.corel-draw') END
WHERE id IN ('toolkit-assets','files');
UPDATE storage.buckets SET file_size_limit=31457280
WHERE id IN ('toolkit-assets','files') AND file_size_limit IS NOT NULL AND file_size_limit<31457280;
COMMIT;
