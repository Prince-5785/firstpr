-- Digest emails go only to confirmed addresses. NULL = not confirmed.
-- Existing typed-in addresses start unconfirmed; the GitHub sign-in email is confirmed on next sign-in
-- only if no address was set (see UsersRepo.upsertFromGithub).
alter table users add column email_verified_at timestamptz;
