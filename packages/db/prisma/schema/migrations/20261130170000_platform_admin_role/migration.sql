-- Admin: every super admin permission, but cannot grant, change or remove super admins.
ALTER TYPE "PlatformRole" ADD VALUE IF NOT EXISTS 'ADMIN' AFTER 'SUPER_ADMIN';
