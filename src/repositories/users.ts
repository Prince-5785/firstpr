import type { Db } from "../lib/db/types";

export type DifficultyPref = "any" | "easy" | "medium" | "hard";

export interface User {
  id: number;
  githubId: string;
  login: string;
  avatarUrl: string | null;
  email: string | null;
  languages: string[];
  topics: string[];
  difficulty: DifficultyPref;
  publicProfile: boolean;
  digestOptIn: boolean;
  onboarded: boolean;
  accessTokenEnc: string | null;
  lastDigestAt: Date | null;
  createdAt: Date;
}

interface Row {
  id: number;
  github_id: string;
  github_login: string;
  avatar_url: string | null;
  email: string | null;
  languages: string[];
  topics: string[];
  difficulty: DifficultyPref;
  public_profile: boolean;
  digest_opt_in: boolean;
  onboarded: boolean;
  access_token_enc: string | null;
  last_digest_at: Date | null;
  created_at: Date;
}

const toUser = (r: Row): User => ({
  id: r.id,
  githubId: r.github_id,
  login: r.github_login,
  avatarUrl: r.avatar_url,
  email: r.email,
  languages: r.languages,
  topics: r.topics,
  difficulty: r.difficulty,
  publicProfile: r.public_profile,
  digestOptIn: r.digest_opt_in,
  onboarded: r.onboarded,
  accessTokenEnc: r.access_token_enc,
  lastDigestAt: r.last_digest_at,
  createdAt: r.created_at,
});

export interface ProfileUpdate {
  languages?: string[];
  topics?: string[];
  difficulty?: DifficultyPref;
  publicProfile?: boolean;
  digestOptIn?: boolean;
  email?: string | null;
  onboarded?: boolean;
}

export class UsersRepo {
  constructor(private readonly db: Db) {}

  /** Insert or refresh a user at sign-in. `created` is true for a first sign-in. */
  async upsertFromGithub(input: {
    githubId: string;
    login: string;
    avatarUrl: string | null;
    email: string | null;
    accessTokenEnc: string;
  }): Promise<{ user: User; created: boolean }> {
    const rows = await this.db.query<Row & { inserted: boolean }>(
      `insert into users (github_id, github_login, avatar_url, email, access_token_enc)
       values ($1, $2, $3, $4, $5)
       on conflict (github_id) do update set
         github_login = excluded.github_login,
         avatar_url = excluded.avatar_url,
         email = coalesce(users.email, excluded.email),
         access_token_enc = excluded.access_token_enc
       returning *, (xmax = 0) as inserted`,
      [input.githubId, input.login, input.avatarUrl, input.email, input.accessTokenEnc],
    );
    const row = rows[0] as Row & { inserted: boolean };
    return { user: toUser(row), created: row.inserted };
  }

  async getById(id: number): Promise<User | null> {
    const rows = await this.db.query<Row>("select * from users where id = $1", [id]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async getByGithubId(githubId: string): Promise<User | null> {
    const rows = await this.db.query<Row>("select * from users where github_id = $1", [githubId]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async getByLogin(login: string): Promise<User | null> {
    const rows = await this.db.query<Row>("select * from users where lower(github_login) = lower($1)", [
      login,
    ]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async updateProfile(id: number, p: ProfileUpdate): Promise<User> {
    const rows = await this.db.query<Row>(
      `update users set
         languages = coalesce($2, languages),
         topics = coalesce($3, topics),
         difficulty = coalesce($4, difficulty),
         public_profile = coalesce($5, public_profile),
         digest_opt_in = coalesce($6, digest_opt_in),
         email = case when $7::boolean then $8 else email end,
         onboarded = coalesce($9, onboarded)
       where id = $1 returning *`,
      [
        id,
        p.languages ?? null,
        p.topics ?? null,
        p.difficulty ?? null,
        p.publicProfile ?? null,
        p.digestOptIn ?? null,
        p.email !== undefined,
        p.email ?? null,
        p.onboarded ?? null,
      ],
    );
    if (!rows[0]) throw new Error(`User ${id} not found`);
    return toUser(rows[0]);
  }

  /** Opted-in users with an email and a non-empty watchlist, not mailed in the last 6 days. */
  async listDigestRecipients(now: Date): Promise<User[]> {
    const rows = await this.db.query<Row>(
      `select u.* from users u
       where u.digest_opt_in and u.email is not null
         and exists (select 1 from watchlist w where w.user_id = u.id)
         and (u.last_digest_at is null or u.last_digest_at < $1::timestamptz - interval '6 days')
       order by u.id`,
      [now.toISOString()],
    );
    return rows.map(toUser);
  }

  async markDigestSent(id: number, at: Date): Promise<void> {
    await this.db.query("update users set last_digest_at = $2 where id = $1", [id, at.toISOString()]);
  }

  async unsubscribe(id: number): Promise<void> {
    await this.db.query("update users set digest_opt_in = false where id = $1", [id]);
  }
}
