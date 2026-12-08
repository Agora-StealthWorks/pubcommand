-- Mini-Blog look: its own border color (content box outline, "Action to take" box); null = the theme's.
SET lock_timeout = '5s';
ALTER TABLE "text_sites" ADD COLUMN "border_color" TEXT;
