SET lock_timeout = '5s';

-- Mini-Blog: stats for a post count from this moment (Reset stats). Null = all time. Views and clicks are kept.
ALTER TABLE "text_posts" ADD COLUMN "stats_reset_at" TIMESTAMP(3);
