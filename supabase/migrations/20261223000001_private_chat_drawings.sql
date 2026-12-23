-- Keep the existing private bucket, its object policies and all current media types.
UPDATE storage.buckets AS bucket
SET allowed_mime_types = bucket.allowed_mime_types || ARRAY(
  SELECT mime FROM unnest(ARRAY['application/dxf','application/postscript','application/vnd.corel-draw']) AS formats(mime)
  WHERE NOT (mime = ANY(bucket.allowed_mime_types))
)
WHERE id = 'chat-attachments' AND public IS FALSE AND allowed_mime_types IS NOT NULL;
