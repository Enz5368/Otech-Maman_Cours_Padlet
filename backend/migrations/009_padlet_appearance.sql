ALTER TABLE padlets ADD COLUMN appearance jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE padlet_posts ADD COLUMN section_id varchar(80);
ALTER TABLE padlet_posts ADD COLUMN color varchar(20) NOT NULL DEFAULT 'default';
