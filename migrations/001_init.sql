-- FirstPR schema (SPEC §7 plus event tracking from PROOF_PLAN §3).

create table if not exists users (
  id serial primary key,
  github_id text not null unique,
  github_login text not null unique,
  avatar_url text,
  email text,
  languages text[] not null default '{}',
  topics text[] not null default '{}',
  difficulty text not null default 'any' check (difficulty in ('any', 'easy', 'medium', 'hard')),
  public_profile boolean not null default false,
  digest_opt_in boolean not null default false,
  onboarded boolean not null default false,
  access_token_enc text,
  last_digest_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists repo_stats (
  repo text primary key,
  stars integer not null default 0,
  archived boolean not null default false,
  default_branch text not null default 'main',
  size_kb integer not null default 0,
  topics text[] not null default '{}',
  language text,
  newcomer_merge_rate real,
  newcomer_pr_sample integer not null default 0,
  median_first_response_hours real,
  response_sample integer not null default 0,
  pushed_at timestamptz,
  has_contributing boolean not null default false,
  has_license boolean not null default false,
  license_spdx text,
  has_coc boolean not null default false,
  pr_restricted boolean not null default false,
  pr_restriction_reason text,
  ai_policy text,
  assignment_required boolean not null default false,
  has_deepwiki boolean not null default false,
  computed_at timestamptz not null default now()
);

create table if not exists briefings (
  issue_url text not null,
  issue_updated_at timestamptz not null,
  json jsonb not null,
  created_at timestamptz not null default now(),
  primary key (issue_url, issue_updated_at)
);

create table if not exists saved_issues (
  user_id integer not null references users(id) on delete cascade,
  issue_url text not null,
  repo text not null,
  title text not null default '',
  status text not null default 'saved'
    check (status in ('saved', 'claimed', 'pr_open', 'merged', 'closed', 'archived')),
  pr_url text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, issue_url)
);

create table if not exists issue_impressions (
  issue_url text not null,
  user_id integer not null references users(id) on delete cascade,
  kind text not null check (kind in ('shown', 'saved')),
  at timestamptz not null default now()
);
create index if not exists issue_impressions_url_kind_at on issue_impressions (issue_url, kind, at);

create table if not exists watchlist (
  user_id integer not null references users(id) on delete cascade,
  repo text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, repo)
);

create table if not exists brief_usage (
  user_id integer not null references users(id) on delete cascade,
  day date not null,
  count integer not null default 0,
  primary key (user_id, day)
);

create table if not exists events (
  id serial primary key,
  user_id integer references users(id) on delete cascade,
  kind text not null check (kind in ('sign_up', 'saved', 'claimed', 'pr_opened', 'merged', 'briefed')),
  issue_url text,
  at timestamptz not null default now()
);
create index if not exists events_kind on events (kind, user_id);

create table if not exists briefing_feedback (
  user_id integer not null references users(id) on delete cascade,
  issue_url text not null,
  helpful boolean not null,
  at timestamptz not null default now(),
  primary key (user_id, issue_url)
);

-- Shared caches: GitHub search results per query, and per-issue timeline signals.
create table if not exists search_cache (
  key text primary key,
  json jsonb not null,
  fetched_at timestamptz not null default now()
);

create table if not exists issue_signals (
  issue_url text primary key,
  json jsonb not null,
  fetched_at timestamptz not null default now()
);
